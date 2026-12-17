// "Discussion karma": the karma of the person behind each comment on a story, averaged over the comments,
// so someone who writes five comments counts five times. The combined karma (each person once) and the
// average per person are sent along for the tooltip.
// Karma is stored on the person's row in users. When it is missing or over a day old, only the number
// is read from HN (user/<name>/karma).
import { run, all, IN_IDS } from './db.js'
import { queueProfile } from './sync.js'

const TTL_MS = 86_400_000
const PARALLEL = 16 // a story page waits for its own commenters
const BACKGROUND = 8 // lists do not wait; their commenters are fetched behind the scenes
const BUDGET_MS = 8000
const BATCH = 100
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

async function save(fetched) {
  if (!fetched.length) return
  const ts = Date.now()
  const slots = fetched.map((_, i) => `($${i * 3 + 1}, $${i * 3 + 2}, 0, $${i * 3 + 3})`).join(',')
  // A new row holds the number only (fetched_at 0); an existing profile keeps everything else.
  await run(
    `INSERT INTO users (id, karma, fetched_at, karma_at) VALUES ${slots}
     ON CONFLICT (id) DO UPDATE SET karma = excluded.karma, karma_at = excluded.karma_at`,
    fetched.flatMap(([n, k]) => [n, k, ts]),
  )
}

// One row per (story, commenter): how many comments they wrote there and the karma we hold (fetched_at 0 = none).
// A story's comments are found by their stored story id (items.root). Asked about a comment, it counts the
// replies under it: that comment's thread is read the same way and walked in memory.
const perAuthor = `c AS (SELECT root, author, CAST(count(*) AS INTEGER) AS n FROM t WHERE author IS NOT NULL AND NOT deleted AND NOT dead GROUP BY root, author)
     SELECT c.root, c.author, c.n, u.karma, coalesce(u.karma_at, 0) AS fetched_at
     FROM c LEFT JOIN users u ON u.id = c.author`
async function commenterRows(ids) {
  const comments = new Set((await all(`SELECT id FROM items WHERE id ${IN_IDS} AND type = 'comment'`, { ids: JSON.stringify(ids) })).map((r) => r.id))
  const stories = ids.filter((id) => !comments.has(id))
  const out = []
  if (stories.length) {
    out.push(...(await all(
      `WITH t AS (SELECT root, author, deleted, dead FROM items WHERE root ${IN_IDS} AND type = 'comment'),
       ${perAuthor}`,
      { ids: JSON.stringify(stories) },
    )))
  }
  if (comments.size) {
    out.push(...(await all(
      `WITH RECURSIVE thread AS MATERIALIZED (
         SELECT id, parent, author, deleted, dead FROM items
         WHERE type = 'comment' AND root IN (SELECT root FROM items WHERE id ${IN_IDS})
       ),
       t AS (
         SELECT parent AS root, id, author, deleted, dead FROM thread WHERE parent ${IN_IDS}
         UNION ALL
         SELECT t.root, i.id, i.author, i.deleted, i.dead FROM thread i JOIN t ON i.parent = t.id
       ),
       ${perAuthor}`,
      { ids: JSON.stringify([...comments]) },
    )))
  }
  return out
}

// For one story's rows. known < commenters means some are still to be fetched; the averages leave those out.
function sumUp(rows) {
  let total = 0, comments = 0, weighted = 0, people = 0
  for (const r of rows) {
    if (r.karma == null) continue
    total += r.karma
    people++
    comments += r.n
    weighted += r.karma * r.n
  }
  return {
    discussion: comments ? Math.round(weighted / comments) : null,
    perPerson: people ? Math.round(total / people) : null,
    total,
    comments: rows.reduce((sum, r) => sum + r.n, 0),
    commenters: rows.length,
    known: rows.filter((r) => r.fetched_at > 0).length,
  }
}
const isDue = (r) => Date.now() - r.fetched_at >= TTL_MS // a stale value still counts until replaced
const PROFILE_TTL_MS = 30 * 86_400_000
// Names that appear on screen get their whole profile (join date, submissions) once, and again after a month.
const needsProfile = (r) => !r.profile_at || Date.now() - r.profile_at >= PROFILE_TTL_MS

/** For a story page: looks up whoever is missing before answering, within a time limit. */
export async function commentKarma(id) {
  const rows = await commenterRows([id])
  const due = rows.filter(isDue)
  const fetched = []
  const deadline = Date.now() + BUDGET_MS
  let next = 0
  const worker = async () => {
    while (next < due.length && Date.now() < deadline) {
      try {
        fetched.push(await fetchKarma(due[next++].author))
      } catch {}
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, due.length) }, worker))
  await save(fetched)
  const got = new Map(fetched)
  return sumUp(rows.map((r) => (got.has(r.author) ? { ...r, karma: got.get(r.author), fetched_at: Date.now() } : r)))
}

// ------------------------------------------------------------------ lists

const queue = new Set()
let pumping = false

async function pump() {
  if (pumping) return
  pumping = true
  try {
    while (queue.size) {
      const batch = [...queue].slice(0, BATCH)
      const fetched = []
      let next = 0
      const worker = async () => {
        while (next < batch.length) {
          try {
            fetched.push(await fetchKarma(batch[next++]))
          } catch {}
        }
      }
      await Promise.all(Array.from({ length: BACKGROUND }, worker))
      await save(fetched)
      for (const n of batch) queue.delete(n) // failures are asked for again by the next list request
    }
  } finally {
    pumping = false
  }
}

/** For lists: answers from what is stored and queues the rest. Returns { id: what sumUp gives }. */
export async function listKarma(ids) {
  if (!ids.length) return {}
  const rows = await commenterRows(ids)
  const stories = new Map()
  for (const r of rows) {
    if (isDue(r)) queue.add(r.author)
    if (!stories.has(r.root)) stories.set(r.root, [])
    stories.get(r.root).push(r)
  }
  pump().catch((e) => console.error(new Date().toISOString(), 'karma lookups failed', e.message))
  return Object.fromEntries([...stories].map(([id, list]) => [id, sumUp(list)]))
}

// ------------------------------------------------------------------ names

const NAME_RE = /^[A-Za-z0-9_-]{1,20}$/
const MAX_NAMES = 300

const held = (names) =>
  all(
    `WITH n AS (SELECT unnest(CAST($names AS VARCHAR[])) AS name)
     SELECT n.name, u.karma, coalesce(u.karma_at, 0) AS fetched_at, coalesce(u.fetched_at, 0) AS profile_at
     FROM n LEFT JOIN users u ON u.id = n.name`,
    { names: JSON.stringify(names) },
  )

/** { name: karma } for those already known; the others are looked up behind the scenes. */
export async function karmaOf(names) {
  const wanted = [...new Set(names.filter((n) => NAME_RE.test(n)))].slice(0, MAX_NAMES)
  if (!wanted.length) return {}
  const rows = await held(wanted)
  for (const r of rows) {
    if (needsProfile(r)) queueProfile(r.name)
    else if (isDue(r)) queue.add(r.name)
  }
  pump().catch((e) => console.error(new Date().toISOString(), 'karma lookups failed', e.message))
  return Object.fromEntries(rows.filter((r) => r.karma != null).map((r) => [r.name, r.karma]))
}

/** For the card on a name. Story and comment counts cover what is stored here. */
export async function person(name) {
  if (!NAME_RE.test(name)) return null
  const [k] = await held([name])
  if (needsProfile(k)) queueProfile(name)
  const [u] = await all('SELECT created, len(CAST(submitted AS INTEGER[])) AS submissions FROM users WHERE id = $name', { name })
  const [c] = await all(
    `SELECT count(*) FILTER (WHERE type IN ('story', 'poll')) AS stories, count(*) FILTER (WHERE type = 'comment') AS comments
     FROM items WHERE author = $name AND NOT deleted AND NOT dead`,
    { name },
  )
  return { karma: k.karma ?? null, created: u?.created ?? null, submissions: u?.submissions ?? null, stories: c.stories, comments: c.comments }
}
