// Small score and comment-count histories for list rows: each story's life, from posting until now,
// cut into equal buckets holding the last value recorded in each.
import { all } from './db.js'

export const BUCKETS = 24
export const MAX_IDS = 1200

/** ids: item ids. Returns { id: { score: [..], comments: [..] } }; null = before anything was recorded. */
export async function sparks(ids) {
  if (!ids.length) return {}
  const rows = await all(
    `WITH s AS (
       SELECT CAST(id AS VARCHAR) AS id, time * 1000 AS t0 FROM items
       WHERE id IN (SELECT unnest(CAST($ids AS INTEGER[])))
     )
     SELECT c.id, c.field,
       CAST(least($last, greatest(0, floor((c.ts - s.t0) * $n / greatest(1, $now - s.t0)))) AS INTEGER) AS bucket,
       arg_max(CAST(c.new_value AS INTEGER), c.ts) AS v
     FROM hist.changes c JOIN s ON c.id = s.id
     WHERE c.kind = 'item' AND c.field IN ('score', 'descendants')
     GROUP BY ALL`,
    { ids: JSON.stringify(ids), now: Date.now(), n: BUCKETS, last: BUCKETS - 1 },
  )
  const out = {}
  for (const r of rows) {
    const story = (out[r.id] ??= { score: Array(BUCKETS).fill(null), comments: Array(BUCKETS).fill(null) })
    story[r.field === 'score' ? 'score' : 'comments'][r.bucket] = r.v
  }
  for (const story of Object.values(out)) {
    // A zero count is not recorded: from when the story was first seen until its first comment it was 0.
    const seen = story.score.findIndex((v) => v != null)
    for (let i = seen; seen >= 0 && i < BUCKETS && story.comments[i] == null; i++) story.comments[i] = 0
    // A bucket with no change keeps the value before it.
    for (const series of Object.values(story)) {
      for (let i = 1; i < series.length; i++) series[i] ??= series[i - 1]
    }
  }
  return out
}
