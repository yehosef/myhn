// DuckDB storage, one process owns the files.
//   hn.duckdb       current state: items, users, feeds, meta
//   history.duckdb  append-only history (attached as `hist`): field-level changes + ranking snapshots
// History lives in its own file so it can grow, be pruned or archived without touching the live data.
// DuckDB allows one writing process per file, so everything goes through this server; for ad-hoc
// analysis use the API or stop the server and open the files with the duckdb CLI.
import { DuckDBInstance } from '@duckdb/node-api'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { siteOf } from './site.js'
import { timed } from './perf.js'

export const DATA_DIR = process.env.HN_DATA_DIR || fileURLToPath(new URL('../data', import.meta.url))
mkdirSync(DATA_DIR, { recursive: true })

const instance = await DuckDBInstance.create(`${DATA_DIR}/hn.duckdb`, {
  threads: process.env.HN_DUCKDB_THREADS || '2',
  memory_limit: process.env.HN_DUCKDB_MEMORY || '1GB',
})

// Runs one async job at a time per connection (a DuckDB connection is not re-entrant).
export class Mutex {
  tail = Promise.resolve()
  async run(fn) {
    const prev = this.tail
    let done
    this.tail = new Promise((r) => (done = r))
    await prev
    try {
      return await fn()
    } finally {
      done()
    }
  }
}

// Runs each job on a connection of its own, the next free one. API reads go through several, so a small
// query (the tag panel, say) does not wait in line behind a list that takes a few hundred milliseconds.
class Pool {
  waiting = []
  constructor(conns) {
    this.conns = conns
    this.free = [...conns]
  }
  async run(fn) {
    const conn = this.free.pop() ?? (await new Promise((r) => this.waiting.push(r)))
    try {
      return await fn(conn)
    } finally {
      const next = this.waiting.shift()
      if (next) next(conn)
      else this.free.push(conn)
    }
  }
}

const writerConn = await instance.connect() // sync worker: all writes, plus reads that must see them
const wLock = new Mutex()
const READERS = Number(process.env.HN_DUCKDB_READERS || 4)
const readers = new Pool(await Promise.all(Array.from({ length: READERS }, () => instance.connect()))) // API reads

const rows = (result) =>
  result.getRowObjects().map((r) => {
    for (const k in r) if (typeof r[k] === 'bigint') r[k] = Number(r[k])
    return r
  })

/** Write statement (serialized). params: array for $1,$2.. or object for $name. */
export const run = (sql, params) => timed(wLock, sql, () => writerConn.run(sql, params))
/** Read on the writer connection (sees every committed write, queues with writes). */
export const wall = (sql, params) => timed(wLock, sql, async () => rows(await writerConn.runAndReadAll(sql, params)))
/** Read on the API connection. BIGINT values come back as numbers. */
export const all = (sql, params) => timed(readers, sql, async (conn) => rows(await conn.runAndReadAll(sql, params)))
export const get = async (sql, params) => (await all(sql, params))[0]

// `IN` clause that takes a JSON array of ints as $ids, so one prepared statement serves any list length.
export const IN_IDS = 'IN (SELECT unnest(CAST($ids AS INTEGER[])))'

await run(`ATTACH '${DATA_DIR}/history.duckdb' AS hist`)

await run(`
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY,
  type VARCHAR, author VARCHAR, time BIGINT, text VARCHAR, url VARCHAR, title VARCHAR,
  score INTEGER, descendants INTEGER, parent INTEGER, poll INTEGER,
  kids VARCHAR,            -- JSON array of child ids, in HN's display order
  parts VARCHAR,           -- JSON array of poll option ids
  dead BOOLEAN NOT NULL DEFAULT false,
  deleted BOOLEAN NOT NULL DEFAULT false,
  first_seen BIGINT NOT NULL,   -- ms epoch when this server first stored it; 0 = imported from an old copy
  fetched_at BIGINT NOT NULL,   -- ms epoch of the last content change
  domain VARCHAR,          -- host of url without www
  site VARCHAR             -- the name HN shows beside the title (see site.js)
);
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR PRIMARY KEY,
  created BIGINT, karma INTEGER, about VARCHAR,
  submitted VARCHAR,       -- JSON array of item ids, newest first
  fetched_at BIGINT NOT NULL,   -- ms epoch of the last full profile; 0 = only the karma number was read
  karma_at BIGINT DEFAULT 0     -- ms epoch of the karma number
);
CREATE TABLE IF NOT EXISTS feeds (
  feed VARCHAR PRIMARY KEY,   -- top | new | best | ask | show | jobs
  ids VARCHAR NOT NULL,       -- JSON array in rank order
  updated_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (k VARCHAR PRIMARY KEY, v VARCHAR);
-- Following is switched off since 0.19.0; the table keeps who was followed. kind 'user' (value = HN username) or 'domain' (value = lowercase host, no www).
CREATE TABLE IF NOT EXISTS follows (
  kind VARCHAR NOT NULL, value VARCHAR NOT NULL, created_at BIGINT NOT NULL,
  PRIMARY KEY (kind, value)
);
-- AI summaries of a story's article, one per story (regenerating replaces it).
CREATE TABLE IF NOT EXISTS summaries (
  item_id INTEGER PRIMARY KEY,
  url VARCHAR, summary VARCHAR, model VARCHAR,
  cost_usd DOUBLE, seconds DOUBLE, created_at BIGINT NOT NULL
);

-- Story pages the reader has opened: last time and the visit before it (unix seconds).
CREATE TABLE IF NOT EXISTS opened (item_id INTEGER PRIMARY KEY, opened_at BIGINT NOT NULL, prev_at BIGINT NOT NULL);

-- Stories the reader kept (see saved.js). kind: 'later' (to read) | 'saved' (long term). Times in ms.
-- removed_at keeps a row after Done or unsave; read_at: opened from that list; summarized_at: when the
-- automatic summary was started.
CREATE TABLE IF NOT EXISTS saved (
  item_id INTEGER NOT NULL, kind VARCHAR NOT NULL, added_at BIGINT NOT NULL,
  removed_at BIGINT, read_at BIGINT, summarized_at BIGINT,
  PRIMARY KEY (item_id, kind)
);

-- Replies to the reader's owner on Hacker News (see replies.js): the comment's id, whose reply it is, when it was read (ms).
CREATE TABLE IF NOT EXISTS replies (id INTEGER PRIMARY KEY, user_id VARCHAR NOT NULL, read_at BIGINT);

-- Topic tags and names for stories in the Top list (see tags.js). pos: the model's order, most central first.
CREATE TABLE IF NOT EXISTS tags (
  item_id INTEGER NOT NULL, tag VARCHAR NOT NULL, kind VARCHAR NOT NULL, pos INTEGER NOT NULL,   -- kind: 'topic' | 'name'
  PRIMARY KEY (item_id, tag)
);
-- One row per story that went through tagging, also when it got no tags.
CREATE TABLE IF NOT EXISTS tagged (
  item_id INTEGER PRIMARY KEY, tagged_at BIGINT NOT NULL, model VARCHAR, sure BOOLEAN, input VARCHAR
);
-- One row per call to the model, for the cost and progress readout.
CREATE TABLE IF NOT EXISTS tag_runs (
  ts BIGINT NOT NULL, model VARCHAR, stories INTEGER, returned INTEGER, cost_usd DOUBLE,
  input_tokens INTEGER, output_tokens INTEGER, seconds DOUBLE, ok BOOLEAN, error VARCHAR
);

-- Users and sites hidden from story lists. Muting is switched off since 0.18.0; the table keeps what was muted.
CREATE TABLE IF NOT EXISTS mutes (
  kind VARCHAR NOT NULL, value VARCHAR NOT NULL, created_at BIGINT NOT NULL,
  PRIMARY KEY (kind, value)
);

-- One row per changed field. field 'created' marks first sight; field 'kids' holds {"add":[..],"del":[..]}.
CREATE TABLE IF NOT EXISTS hist.changes (
  ts BIGINT NOT NULL,        -- ms epoch, when this server saw the change
  kind VARCHAR NOT NULL,     -- 'item' | 'user'
  id VARCHAR NOT NULL,
  field VARCHAR NOT NULL,
  old_value VARCHAR, new_value VARCHAR
);
-- The full ranking (up to 500 ids, rank = position) each time a list differs from the previous one.
CREATE TABLE IF NOT EXISTS hist.rank_snapshots (
  ts BIGINT NOT NULL,
  feed VARCHAR NOT NULL,
  ids INTEGER[] NOT NULL
);
`)

// ---------------------------------------------------------------- upgrades (each safe to repeat)

// Karma numbers used to live in a table of their own. They move into users; the old table goes last, so
// an interrupted upgrade is finished on the next start.
await run('ALTER TABLE users ADD COLUMN IF NOT EXISTS karma_at BIGINT DEFAULT 0')
if ((await wall("SELECT 1 FROM duckdb_tables() WHERE table_name = 'karma' AND database_name = current_database()")).length) {
  await run('UPDATE users SET karma_at = fetched_at WHERE karma_at = 0')
  await run('UPDATE users SET karma = k.karma, karma_at = k.fetched_at FROM karma k WHERE users.id = k.id AND k.fetched_at > users.karma_at')
  await run('INSERT INTO users (id, karma, fetched_at, karma_at) SELECT id, karma, 0, fetched_at FROM karma WHERE id NOT IN (SELECT id FROM users)')
  await run('DROP TABLE karma')
}
// Where a summary's text came from ('page' | 'diffbot' | 'firecrawl' | 'search' | 'none') and what was tried to get it.
await run('ALTER TABLE summaries ADD COLUMN IF NOT EXISTS source VARCHAR')
await run('ALTER TABLE summaries ADD COLUMN IF NOT EXISTS tried VARCHAR')
// The older copy this database was imported from put the story's title and link on comments.
await run("UPDATE items SET title = NULL, url = NULL WHERE type = 'comment' AND first_seen = 0 AND (title IS NOT NULL OR url IS NOT NULL)")

// Where each link points. Added after the fact, so rows that have a link but no domain are filled here.
await run('ALTER TABLE items ADD COLUMN IF NOT EXISTS domain VARCHAR')
await run('ALTER TABLE items ADD COLUMN IF NOT EXISTS site VARCHAR')
const unfilled = (await wall("SELECT id, url FROM items WHERE domain IS NULL AND url <> ''"))
  .map((r) => ({ id: r.id, ...siteOf(r.url) }))
  .filter((r) => r.domain)
if (unfilled.length) {
  await run('CREATE OR REPLACE TEMP TABLE site_fill (id INTEGER, domain VARCHAR, site VARCHAR)')
  const appender = await writerConn.createAppender('site_fill')
  for (const r of unfilled) {
    appender.appendInteger(r.id)
    appender.appendVarchar(r.domain)
    appender.appendVarchar(r.site)
    appender.endRow()
  }
  appender.closeSync()
  await run('UPDATE items SET domain = f.domain, site = f.site FROM site_fill f WHERE items.id = f.id')
  await run('DROP TABLE site_fill')
}

// Saved as a library. Each saved row keeps a copy of what was saved (title, link, author, time;
// for a comment its text and story), so the lists still read right if HN removes the item. user_id is 1
// while the reader has one user; it is there so these rows can move to an accounts database later.
await run('ALTER TABLE saved ADD COLUMN IF NOT EXISTS user_id INTEGER DEFAULT 1')
for (const [col, type] of [
  ['item_type', 'VARCHAR'], ['title', 'VARCHAR'], ['url', 'VARCHAR'], ['author', 'VARCHAR'], ['item_time', 'BIGINT'],
  ['text', 'VARCHAR'], ['story_id', 'INTEGER'], ['story_title', 'VARCHAR'],
]) {
  await run(`ALTER TABLE saved ADD COLUMN IF NOT EXISTS ${col} ${type}`)
}
await run(`UPDATE saved SET item_type = i.type, title = i.title, url = i.url, author = i.author, item_time = i.time
           FROM items i WHERE saved.item_id = i.id AND saved.item_type IS NULL`)
await run(`
-- The reader's own tags on an item, lowercase words with hyphens (see saved.js). They belong to the item,
-- not to one list, so they survive Done, unsave and Undo.
CREATE TABLE IF NOT EXISTS my_tags (
  user_id INTEGER NOT NULL DEFAULT 1, item_id INTEGER NOT NULL, tag VARCHAR NOT NULL, added_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, item_id, tag)
);
-- Automatic topics or names the reader hid on one item. Hidden everywhere, for this one user.
CREATE TABLE IF NOT EXISTS hidden_tags (
  user_id INTEGER NOT NULL DEFAULT 1, item_id INTEGER NOT NULL, tag VARCHAR NOT NULL,
  PRIMARY KEY (user_id, item_id, tag)
);
-- The reader's note on an item.
CREATE TABLE IF NOT EXISTS my_notes (
  user_id INTEGER NOT NULL DEFAULT 1, item_id INTEGER NOT NULL, note VARCHAR NOT NULL, updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);
`)

export async function closeAll() {
  try {
    await run('CHECKPOINT')
    await run('CHECKPOINT hist')
  } catch {}
  try {
    writerConn.closeSync()
    for (const conn of readers.conns) conn.closeSync()
    instance.closeSync()
  } catch {}
}
