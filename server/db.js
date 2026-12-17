// DuckDB storage, one process owns the files.
//   hn.duckdb       current state: items, users, feeds, meta
//   history.duckdb  append-only history (attached as `hist`): field-level changes + ranking snapshots
// History lives in its own file so it can grow, be pruned or archived without touching the live data.
// DuckDB allows one writing process per file, so everything goes through this server; for ad-hoc
// analysis use the API or stop the server and open the files with the duckdb CLI.
import { DuckDBInstance } from '@duckdb/node-api'
import { mkdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { siteOf } from './site.js'
import { timed } from './perf.js'

export const DATA_DIR = process.env.HN_DATA_DIR || fileURLToPath(new URL('../data', import.meta.url))
mkdirSync(DATA_DIR, { recursive: true })

const instance = await DuckDBInstance.create(`${DATA_DIR}/hn.duckdb`, {
  threads: process.env.HN_DUCKDB_THREADS || '2',
  memory_limit: process.env.HN_DUCKDB_MEMORY || '1GB',
  checkpoint_threshold: '128MB', // checkpoints are normally run by the timer at the end of this file; this is the backstop
})

// Runs one async job at a time per connection (a DuckDB connection is not re-entrant).
export class Mutex {
  tail = Promise.resolve()
  pending = 0 // jobs running or waiting
  async run(fn) {
    const prev = this.tail
    let done
    this.tail = new Promise((r) => (done = r))
    this.pending++
    await prev
    try {
      return await fn()
    } finally {
      this.pending--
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
  site VARCHAR,            -- the name HN shows beside the title (see site.js)
  root INTEGER             -- for a comment: the id of the story it is under (see roots.js)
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

-- Story pages each reader has opened: last time and the visit before it (unix seconds).
CREATE TABLE IF NOT EXISTS opened (
  user_id INTEGER NOT NULL DEFAULT 1, item_id INTEGER NOT NULL, opened_at BIGINT NOT NULL, prev_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);
-- Each reader's "Mark all as seen" moment (unix seconds, see seen.js).
CREATE TABLE IF NOT EXISTS seen_marks (user_id INTEGER PRIMARY KEY, seen_at BIGINT NOT NULL);

-- Stories the reader kept (see saved.js). kind: 'later' (to read) | 'saved' (long term). Times in ms.
-- removed_at keeps a row after Done or unsave; read_at: opened from that list; summarized_at: when the
-- automatic summary was started.
CREATE TABLE IF NOT EXISTS saved (
  item_id INTEGER NOT NULL, kind VARCHAR NOT NULL, added_at BIGINT NOT NULL,
  removed_at BIGINT, read_at BIGINT, summarized_at BIGINT, user_id INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, item_id, kind)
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

// The story each comment is under. A database that has many comments without it (one from before the column,
// or a bulk import) is filled here in one pass, before the server answers; roots.js keeps it up to date.
await run('ALTER TABLE items ADD COLUMN IF NOT EXISTS root INTEGER')
// Counted by what could be filled now: comments whose parent was never stored stay without one.
const fillable = `SELECT count(*) AS n FROM items c JOIN items p ON p.id = c.parent
  WHERE c.type = 'comment' AND c.root IS NULL AND p.type IS NOT NULL AND (p.type <> 'comment' OR p.root IS NOT NULL)`
if ((await wall(fillable))[0].n > 20_000) {
  await fillRoots()
}
async function fillRoots() {
  const t0 = Date.now()
  console.log(new Date().toISOString(), 'storing the story id of every comment (one time)')
  const [ids, parents, kinds] = (
    await writerConn.runAndReadAll(
      `SELECT id, coalesce(parent, -1), CAST(CASE WHEN type = 'comment' THEN 1 WHEN type IS NULL THEN 2 ELSE 0 END AS INTEGER) FROM items ORDER BY id`,
    )
  ).getColumns()
  const at = (id) => {
    let lo = 0, hi = ids.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (ids[mid] === id) return mid
      if (ids[mid] < id) lo = mid + 1
      else hi = mid - 1
    }
    return -1
  }
  const UNKNOWN = -1
  const rootOf = new Int32Array(ids.length) // 0 = not looked at yet
  const path = []
  for (let i = 0; i < ids.length; i++) {
    if (kinds[i] !== 1 || rootOf[i]) continue
    let cur = i, found = UNKNOWN
    path.length = 0
    while (path.length < 10_000) {
      if (rootOf[cur]) {
        found = rootOf[cur]
        break
      }
      path.push(cur)
      const p = at(parents[cur])
      if (p < 0 || kinds[p] === 2) break
      if (kinds[p] === 0) {
        found = ids[p]
        break
      }
      cur = p
    }
    for (const j of path) rootOf[j] = found
  }
  await run('CREATE OR REPLACE TEMP TABLE root_fill (id INTEGER, root INTEGER)')
  const appender = await writerConn.createAppender('root_fill')
  for (let i = 0; i < ids.length; i++) {
    if (rootOf[i] <= 0) continue
    appender.appendInteger(ids[i])
    appender.appendInteger(rootOf[i])
    appender.endRow()
  }
  appender.closeSync()
  // In slices, so each transaction stays small enough for a low memory limit.
  const STEP = 400_000
  for (let i = 0; i < ids.length; i += STEP) {
    await run(
      `UPDATE items SET root = f.root FROM root_fill f
       WHERE items.id = f.id AND items.id BETWEEN $lo AND $hi AND f.id BETWEEN $lo AND $hi AND items.root IS NULL`,
      { lo: ids[i], hi: ids[Math.min(ids.length, i + STEP) - 1] },
    )
    await run('CHECKPOINT')
  }
  await run('DROP TABLE root_fill')
  console.log(new Date().toISOString(), `story ids stored in ${Math.round((Date.now() - t0) / 1000)}s`)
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

// Saves, opened stories and the seen mark used to be keyed without the person, which holds one reader only.
// DuckDB cannot change a primary key, so each table is rebuilt, in one transaction.
const keyOf = async (table) =>
  (await wall(
    `SELECT array_to_string(constraint_column_names, ',') AS k FROM duckdb_constraints()
     WHERE database_name = current_database() AND table_name = $table AND constraint_type = 'PRIMARY KEY'`,
    { table },
  ))[0]?.k
async function rekey(table, definition, columns, select) {
  await run('BEGIN')
  try {
    await run(`CREATE TABLE ${table}_rekeyed (${definition})`)
    await run(`INSERT INTO ${table}_rekeyed (${columns}) SELECT ${select} FROM ${table}`)
    await run(`DROP TABLE ${table}`)
    await run(`ALTER TABLE ${table}_rekeyed RENAME TO ${table}`)
    await run('COMMIT')
  } catch (e) {
    await run('ROLLBACK').catch(() => {})
    throw e
  }
}
if ((await keyOf('saved')) === 'item_id,kind') {
  const rest = 'item_id, kind, added_at, removed_at, read_at, summarized_at, item_type, title, url, author, item_time, text, story_id, story_title'
  await rekey(
    'saved',
    `item_id INTEGER NOT NULL, kind VARCHAR NOT NULL, added_at BIGINT NOT NULL,
     removed_at BIGINT, read_at BIGINT, summarized_at BIGINT, user_id INTEGER NOT NULL DEFAULT 1,
     item_type VARCHAR, title VARCHAR, url VARCHAR, author VARCHAR, item_time BIGINT,
     text VARCHAR, story_id INTEGER, story_title VARCHAR,
     PRIMARY KEY (user_id, item_id, kind)`,
    `user_id, ${rest}`,
    `coalesce(user_id, 1), ${rest}`,
  )
}
if ((await keyOf('opened')) === 'item_id') {
  await rekey(
    'opened',
    `user_id INTEGER NOT NULL DEFAULT 1, item_id INTEGER NOT NULL, opened_at BIGINT NOT NULL, prev_at BIGINT NOT NULL,
     PRIMARY KEY (user_id, item_id)`,
    'user_id, item_id, opened_at, prev_at',
    '1, item_id, opened_at, prev_at',
  )
}
// The mark used to be one value in meta.
await run(`INSERT OR IGNORE INTO seen_marks SELECT 1, CAST(v AS BIGINT) FROM meta WHERE k = 'seen_at'`)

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

// Saved items the reader has reviewed (accepted their categories). Like own tags, this belongs to the item and
// outlasts unsave and Undo. When the table first appears, items the reader had already tagged count as reviewed.
if (!(await wall("SELECT 1 FROM duckdb_tables() WHERE table_name = 'reviewed' AND database_name = current_database()")).length) {
  await run('BEGIN')
  try {
    await run(`CREATE TABLE reviewed (
      user_id INTEGER NOT NULL DEFAULT 1, item_id INTEGER NOT NULL, reviewed_at BIGINT NOT NULL,
      PRIMARY KEY (user_id, item_id)
    )`)
    await run('INSERT INTO reviewed SELECT user_id, item_id, max(added_at) FROM my_tags GROUP BY user_id, item_id')
    await run('COMMIT')
  } catch (e) {
    await run('ROLLBACK').catch(() => {})
    throw e
  }
}

// ---------------------------------------------------------------- checkpoints
// A checkpoint folds the write-ahead log into the database file, and every write waits while it runs, which
// can be seconds. Left to itself DuckDB does it inside whichever write passes 16 MB, so it is run from here
// instead: when no write is in line and the reader has not changed anything in the last few seconds.
const CHECKPOINT_AT = 16 * 1024 ** 2
const QUIET_MS = 10_000
let userWroteAt = 0
export const noteUserWrite = () => {
  userWroteAt = Date.now()
}
const walBytes = (file) => {
  try {
    return statSync(`${DATA_DIR}/${file}.wal`).size
  } catch {
    return 0
  }
}
const checkpointer = setInterval(async () => {
  for (const [file, sql] of [['hn.duckdb', 'CHECKPOINT'], ['history.duckdb', 'CHECKPOINT hist']]) {
    if (wLock.pending || Date.now() - userWroteAt < QUIET_MS) return
    if (walBytes(file) < CHECKPOINT_AT) continue
    await run(sql).catch((e) => console.error(new Date().toISOString(), 'checkpoint failed', file, e.message))
  }
}, 5000)
checkpointer.unref()

export async function closeAll() {
  clearInterval(checkpointer)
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
