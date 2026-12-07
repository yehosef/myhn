// "Comment karma": the combined karma of everyone who commented on a story, each person once.
// Karma comes from the stored user record or the small karma table, whichever was fetched later; when
// that is missing or over a day old, only the number is read from HN (user/<name>/karma).
import { run, all } from './db.js'

const TTL_MS = 86_400_000
const PARALLEL = 16
const BUDGET_MS = 8000
const BASE = 'https://hacker-news.firebaseio.com/v0'
const inFlight = new Map() // name -> promise, so two requests do not fetch the same person twice

function fetchKarma(name) {
  let p = inFlight.get(name)
  if (!p) {
    p = fetch(`${BASE}/user/${encodeURIComponent(name)}/karma.json`, { signal: AbortSignal.timeout(10_000) })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return [name, await res.json()]
      })
      .finally(() => inFlight.delete(name))
    inFlight.set(name, p)
  }
  return p
}

/** Returns { total, commenters, known }; known < commenters means some are still to be fetched. */
export async function commentKarma(id) {
  // One row per commenter with the newest copy of their karma we hold (fetched_at 0 = none).
  const rows = await all(
    `WITH RECURSIVE t AS (
       SELECT id, author, deleted FROM items WHERE parent = $id AND type = 'comment' AND NOT dead
       UNION ALL
       SELECT i.id, i.author, i.deleted FROM items i JOIN t ON i.parent = t.id WHERE i.type = 'comment' AND NOT i.dead
     ),
     c AS (SELECT DISTINCT author FROM t WHERE author IS NOT NULL AND NOT deleted)
     SELECT c.author,
            CASE WHEN coalesce(u.fetched_at, 0) >= coalesce(k.fetched_at, 0) THEN u.karma ELSE k.karma END AS karma,
            greatest(coalesce(u.fetched_at, 0), coalesce(k.fetched_at, 0)) AS fetched_at
     FROM c LEFT JOIN users u ON u.id = c.author LEFT JOIN karma k ON k.id = c.author`,
    { id },
  )
  const commenters = rows.map((r) => r.author)
  if (!commenters.length) return { total: 0, commenters: 0, known: 0 }

  const have = new Map(rows.filter((r) => r.fetched_at > 0).map((r) => [r.author, r.karma])) // a stale value still beats none
  const due = rows.filter((r) => Date.now() - r.fetched_at >= TTL_MS).map((r) => r.author)

  const fetched = []
  const deadline = Date.now() + BUDGET_MS
  let next = 0
  const worker = async () => {
    while (next < due.length && Date.now() < deadline) {
      try {
        fetched.push(await fetchKarma(due[next++]))
      } catch {}
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, due.length) }, worker))

  if (fetched.length) {
    const ts = Date.now()
    const slots = fetched.map((_, i) => `($${i * 3 + 1}, $${i * 3 + 2}, $${i * 3 + 3})`).join(',')
    await run(`INSERT OR REPLACE INTO karma VALUES ${slots}`, fetched.flatMap(([n, k]) => [n, k, ts]))
    for (const [n, k] of fetched) have.set(n, k)
  }

  const total = commenters.reduce((sum, n) => sum + (have.get(n) ?? 0), 0)
  return { total, commenters: commenters.length, known: commenters.filter((n) => have.has(n)).length }
}
