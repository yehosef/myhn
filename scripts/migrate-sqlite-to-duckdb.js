// One-off: copy the SQLite files (hn.sqlite, history.sqlite) into the DuckDB files the server now uses.
//   bun scripts/migrate-sqlite-to-duckdb.js [dir-with-sqlite-files]
// Run with the server stopped (DuckDB allows one writing process). The SQLite files are only read.
// Refuses to run when hn.duckdb already holds items.
import { fileURLToPath } from 'node:url'
import { run, wall, closeAll, DATA_DIR } from '../server/db.js'

const SRC = process.argv[2] || fileURLToPath(new URL('../data', import.meta.url))
const t0 = Date.now()

if ((await wall('SELECT count(*) AS n FROM items'))[0].n > 0) {
  console.error(`${DATA_DIR}/hn.duckdb already has items; refusing to import on top of them`)
  process.exit(1)
}

await run('INSTALL sqlite; LOAD sqlite;')
await run(`ATTACH '${SRC}/hn.sqlite' AS lite (TYPE sqlite, READ_ONLY)`)
await run(`ATTACH '${SRC}/history.sqlite' AS litehist (TYPE sqlite, READ_ONLY)`)

console.log('items')
await run(`INSERT INTO items (id, type, author, time, text, url, title, score, descendants, parent, poll, kids, parts,
                                dead, deleted, first_seen, fetched_at)
  SELECT id, type, author, time, text, url, title, score, descendants, parent, poll, kids, parts,
         dead <> 0, deleted <> 0, first_seen, fetched_at FROM lite.items ORDER BY id`)
console.log('users, feeds, meta')
await run(`INSERT INTO users SELECT id, created, karma, about, submitted, fetched_at, fetched_at FROM lite.users`)
await run(`INSERT INTO feeds SELECT feed, ids, updated_at FROM lite.feeds`)
await run(`INSERT INTO meta SELECT key, value FROM lite.meta`)
console.log('changes')
await run(`INSERT INTO hist.changes
  SELECT ts, kind, id, field, CAST(old_value AS VARCHAR), CAST(new_value AS VARCHAR) FROM litehist.changes ORDER BY ts`)

// Ranking snapshots are packed little-endian int32 blobs in SQLite; DuckDB keeps real integer lists.
console.log('rank snapshots')
const snaps = await wall('SELECT ts, feed, ids FROM litehist.rank_snapshots ORDER BY ts')
for (const s of snaps) {
  const bytes = s.ids.bytes ?? s.ids
  const ints = Array.from(new Int32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)))
  await run('INSERT INTO hist.rank_snapshots VALUES ($ts, $feed, CAST($ids AS INTEGER[]))', { ts: s.ts, feed: s.feed, ids: JSON.stringify(ints) })
}

await run('DETACH lite')
await run('DETACH litehist')
const n = async (t) => (await wall(`SELECT count(*) AS n FROM ${t}`))[0].n
console.log({
  items: await n('items'),
  users: await n('users'),
  changes: await n('hist.changes'),
  snapshots: await n('hist.rank_snapshots'),
  seconds: Math.round((Date.now() - t0) / 1000),
})
await closeAll()
