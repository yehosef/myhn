// "Seen" mark: one moment in time (unix seconds). Stories and comments posted before it count as seen.
import { run, get, all } from './db.js'
import { hub } from './hub.js'

const KEY = 'seen_at'

export async function getSeen() {
  const row = await get('SELECT v FROM meta WHERE k = $k', { k: KEY })
  return { at: Number(row?.v) || 0 }
}

/** at: unix seconds; omitted = now. Returns the new mark and the one it replaced (for undo). */
export async function setSeen(at) {
  const prev = (await getSeen()).at
  const now = Math.floor(Date.now() / 1000)
  const next = Number.isFinite(at) ? Math.max(0, Math.min(now, Math.floor(at))) : now
  await run('INSERT OR REPLACE INTO meta VALUES ($k, $v)', { k: KEY, v: String(next) })
  hub.send('seen', { at: next })
  return { at: next, prev }
}

/**
 * Adds newComments to each story posted before the mark: stored replies at any depth that are newer
 * than it. Stories newer than the mark are new as a whole and get no count.
 */
export async function withNewComments(stories) {
  const { at } = await getSeen()
  if (!at) return stories
  const ids = stories.filter((s) => s.time <= at && s.descendants > 0).map((s) => s.id)
  if (!ids.length) return stories
  const rows = await all(
    `WITH RECURSIVE t AS (
       SELECT parent AS root, id, time, deleted FROM items
       WHERE parent IN (SELECT unnest(CAST($ids AS INTEGER[]))) AND type = 'comment' AND NOT dead
       UNION ALL
       SELECT t.root, i.id, i.time, i.deleted FROM items i JOIN t ON i.parent = t.id
       WHERE i.type = 'comment' AND NOT i.dead
     )
     SELECT root, count(*) AS n FROM t WHERE time > $at AND NOT deleted GROUP BY root`,
    { ids: JSON.stringify(ids), at },
  )
  const counts = new Map(rows.map((r) => [r.root, r.n]))
  for (const s of stories) if (counts.has(s.id)) s.newComments = counts.get(s.id)
  return stories
}
