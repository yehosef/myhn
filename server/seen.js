// What counts as seen.
//   The mark ("Mark all as seen"): one moment in time (unix seconds). Comments posted before it are
//   seen. A story is seen by it when it was posted before it and, in a list whose rankings are kept
//   (top, best, ask, show), was in that list at that moment.
//   Opening a story's page: the story is seen, and its comments are counted as new from then.
import { run, get, all, wall, IN_IDS } from './db.js'
import { hub } from './hub.js'

const RANKED = new Set(['top', 'best', 'ask', 'show'])
const SAME_VISIT_S = 600 // reopening within this keeps what was new on the first look

export async function getSeen(user) {
  const row = await get('SELECT seen_at AS at FROM seen_marks WHERE user_id = $user', { user })
  return { at: row?.at || 0 }
}

/** at: unix seconds; omitted = now. Returns the new mark and the one it replaced (for undo). */
export async function setSeen(user, at) {
  const prev = (await getSeen(user)).at
  const now = Math.floor(Date.now() / 1000)
  const next = Number.isFinite(at) ? Math.max(0, Math.min(now, Math.floor(at))) : now
  await run('INSERT OR REPLACE INTO seen_marks VALUES ($user, $at)', { user, at: next })
  hub.sendTo(user, 'seen', { at: next })
  return { at: next, prev }
}

/** Records that a story's page was opened. Returns { prev }: when it was opened before, or 0. */
export async function recordOpen(user, id) {
  const now = Math.floor(Date.now() / 1000)
  const row = (await wall('SELECT opened_at, prev_at FROM opened WHERE user_id = $user AND item_id = $id', { user, id }))[0]
  const prev = !row ? 0 : now - row.opened_at > SAME_VISIT_S ? row.opened_at : row.prev_at
  await run('INSERT OR REPLACE INTO opened VALUES ($user, $id, $at, $prev)', { user, id, at: now, prev })
  return { prev }
}

// Ids that were in the list when the mark was set; null when that list keeps no rankings that far back.
async function listedAt(feed, at) {
  if (!at || !RANKED.has(feed)) return null
  const rows = await all(
    `SELECT unnest(ids) AS id FROM (
       SELECT ids FROM hist.rank_snapshots WHERE feed = $feed AND ts <= $ts ORDER BY ts DESC LIMIT 1)`,
    { feed, ts: at * 1000 + 999 },
  )
  return rows.length ? new Set(rows.map((r) => r.id)) : null
}

/**
 * Adds `seen` to each story and, for seen ones, newComments: stored replies at any depth that are
 * newer than the later of the mark and the last visit. feed: the list the stories are shown in.
 */
export async function annotate(stories, user, feed = null) {
  if (!stories.length) return stories
  const { at } = await getSeen(user)
  const listed = await listedAt(feed, at)
  const opened = new Map(
    (await all(`SELECT item_id, opened_at FROM opened WHERE user_id = $user AND item_id ${IN_IDS}`, { user, ids: JSON.stringify(stories.map((s) => s.id)) })).map((r) => [r.item_id, r.opened_at]),
  )
  const since = new Map() // seen stories only: comments after this moment are new
  for (const s of stories) {
    const byMark = !!at && s.time <= at && (!listed || listed.has(s.id))
    const base = Math.max(byMark ? at : 0, opened.get(s.id) ?? 0)
    s.seen = base > 0
    s.byMark = byMark // the story page needs to know whether the mark covers this story
    delete s.newComments
    if (base && s.descendants > 0) since.set(s.id, base)
  }
  if (!since.size) return stories
  const rows = await all(
    `WITH base AS (
       SELECT unnest(CAST($ids AS INTEGER[])) AS root, unnest(CAST($since AS BIGINT[])) AS since
     )
     SELECT i.root, count(*) AS n FROM items i JOIN base ON i.root = base.root
     WHERE i.root IN (SELECT root FROM base) AND i.type = 'comment'
       AND i.time > base.since AND NOT i.deleted AND NOT i.dead GROUP BY i.root`,
    { ids: JSON.stringify([...since.keys()]), since: JSON.stringify([...since.values()]) },
  )
  const counts = new Map(rows.map((r) => [r.root, r.n]))
  for (const s of stories) if (counts.has(s.id)) s.newComments = counts.get(s.id)
  return stories
}

// The "Show" choice on story lists. 'new': not seen. 'activity': not seen, or with new comments.
export const SHOW = {
  new: (s) => !s.seen,
  activity: (s) => !s.seen || s.newComments > 0,
}
