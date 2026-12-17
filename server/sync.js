// Live sync from the Hacker News Firebase API into DuckDB.
//
//   feed streams (top/new/best/ask/show/jobs)  -> signal only; the full list is re-read over REST
//   updates stream                              -> changed item ids and profile names
//   maxitem poll                                -> every new id is fetched, so nothing is missed
//   fetch queue (3 priorities)                  -> batch diff against stored rows, upsert, log changes
//
// Writes to hn.duckdb and history.duckdb are separate commits (DuckDB cannot write two attached
// databases in one transaction). A crash between the two can lose a few history rows, so the
// changelog is best-effort, not gap-free.
import { statSync } from 'node:fs'
import { run, wall, all, IN_IDS, Mutex, DATA_DIR } from './db.js'
import { hub } from './hub.js'
import { siteOf } from './site.js'
import { linkRoots } from './roots.js'
import { tagSummary } from './tags.js'

const BASE = 'https://hacker-news.firebaseio.com/v0'
export const FEEDS = {
  top: 'topstories',
  new: 'newstories',
  best: 'beststories',
  ask: 'askstories',
  show: 'showstories',
  jobs: 'jobstories',
}

const CONCURRENCY = 32 // parallel item fetches
const FLUSH_ROWS = 100 // items per database batch
const WATCHDOG_MS = 60_000 // no bytes (keep-alives included) for this long -> reconnect
const FEED_DEBOUNCE_MS = 500
const RECONCILE_MS = 5 * 60_000 // refetch every listed story and re-check comment trees
const MAXITEM_POLL_MS = 5_000
const SLOW_RETRY_MS = 60_000 // a new or recent item that keeps failing
// HN lets a comment be edited or deleted for two hours, and its update notices are not replayed. After
// time away, everything posted since three hours before we lost touch is fetched again.
const EDIT_WINDOW_MS = 3 * 3_600_000
const MAX_REFRESH = 40_000
const REREAD_CHUNK = 2_000 // imported items queued at a time
const ALIVE_MS = 60_000 // how often "still connected" is written down for the next start
const START_LOOKBACK = 3_000 // on a fresh database, start scanning this many ids behind maxitem
const MAX_CATCHUP = 100_000 // after downtime, scan at most this many ids
const HISTORY_DAYS = Number(process.env.HN_HISTORY_DAYS || 0) // 0 = keep forever
const FRESH_SECONDS = 600 // an item younger than this counts as "new" in the indicator

// Lists whose position history is kept. "new" and "jobs" are ordered by time, so a position there
// says nothing the timestamp does not.
export const RANK_HISTORY_FEEDS = new Set(['top', 'best', 'ask', 'show'])

const now = () => Date.now()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(new Date().toISOString(), ...a)
const json = (list) => JSON.stringify(list)

async function getJSON(path) {
  const res = await fetch(`${BASE}/${path}.json`, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`)
  return res.json()
}

const meta = {
  get: async (k) => (await wall('SELECT v FROM meta WHERE k = $k', { k }))[0]?.v ?? null,
  set: (k, v) => run('INSERT OR REPLACE INTO meta VALUES ($k, $v)', { k, v: String(v) }),
}

// ---------------------------------------------------------------- state

const startedAt = now()
const streams = new Map() // name -> { connected, lastSeen, everConnected, ctrl }
const feeds = {} // feed -> number[]
let remoteMax = 0
let scanned = 0 // highest id handed to the queue by the maxitem scan
// Ids the scan queued that are not stored yet, in ascending order. The bookmark saved for the next start
// (meta 'scanned') stays just below the oldest of them, so a restart fetches whatever was still waiting.
const pending = new Set()
let bookmark = 0
const mustRefresh = new Set() // stored items being fetched again after time away
const quietIds = new Set() // reply backfill: stored without history rows, notices or "new" counts
const gone = new Set() // backfill ids HN has nothing for or that kept failing; not asked for again until a restart
const fill = { running: false, done: false, capped: false, limitGb: Number(process.env.HN_FILL_MAX_GB || 3), sweep: 0, cursor: null, stored: 0, missing: null }
let itemCount = 0
let localMax = 0
let lastChangeAt = 0
// HN publishes its "updates" list on a roughly steady beat; the header draws a countdown from these.
let lastUpdateAt = 0
let updateGaps = []
const updateInterval = () => (updateGaps.length ? [...updateGaps].sort((a, b) => a - b)[updateGaps.length >> 1] : 31_000)

// ---------------------------------------------------------------- queue

// 0 = listed stories and on-demand, 1 = updates stream and new ids, 2 = comment-tree crawl,
// 3 = reply backfill (stored quietly, only when nothing else waits).
const queues = [new Map(), new Map(), new Map(), new Map()] // id -> crawl flag
const inflight = new Map() // id -> priority
const dirty = new Map() // id -> { p, crawl } enqueued again while being fetched
const nullRetries = new Map()
const results = []
let flushTimer = null
let flushing = false

export function enqueue(id, p = 1, crawl = false) {
  if (!Number.isInteger(id) || id <= 0) return
  if (inflight.has(id)) {
    const d = dirty.get(id)
    dirty.set(id, { p: Math.min(d?.p ?? 9, p), crawl: crawl || !!d?.crawl })
    return
  }
  for (let i = 0; i < queues.length; i++) {
    if (!queues[i].has(id)) continue
    const flag = queues[i].get(id) || crawl
    if (i <= p) {
      queues[i].set(id, flag)
      return
    }
    queues[i].delete(id)
    crawl = flag
  }
  queues[p].set(id, crawl)
  pump()
}

function takeNext() {
  for (let p = 0; p < queues.length; p++) {
    const it = queues[p].entries().next()
    if (!it.done) {
      queues[p].delete(it.value[0])
      return { id: it.value[0], crawl: it.value[1], p }
    }
  }
  return null
}

function pump() {
  while (inflight.size < CONCURRENCY) {
    const next = takeNext()
    if (!next) return
    fetchOne(next)
  }
}

async function fetchOne({ id, crawl, p }) {
  inflight.set(id, p)
  try {
    const it = await getJSON(`item/${id}`)
    results.push({ id, it, crawl })
    scheduleFlush()
  } catch (e) {
    const n = (nullRetries.get(id) ?? 0) + 1
    nullRetries.set(id, n)
    if (n <= 3) setTimeout(() => enqueue(id, p, crawl), 2000 * n)
    else if (quietIds.delete(id)) gone.add(id) // the backfill does not insist
    else if (pending.has(id) || mustRefresh.has(id)) {
      // A new or recently missed item is never dropped: keep trying, slowly.
      if (n === 4) log('item keeps failing, retrying every minute', id, e.message)
      setTimeout(() => enqueue(id, p, crawl), SLOW_RETRY_MS)
    } else log('give up on item', id, e.message)
  } finally {
    inflight.delete(id)
    const d = dirty.get(id)
    if (d) {
      dirty.delete(id)
      enqueue(id, d.p, d.crawl)
    }
    pump()
  }
}

function scheduleFlush() {
  if (flushTimer || flushing) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    flush()
  }, 30)
}

async function flush() {
  if (flushing) return
  flushing = true
  try {
    while (results.length) {
      const batch = results.splice(0, FLUSH_ROWS)
      try {
        await applyBatch(batch)
        await saveBookmark()
      } catch (e) {
        log('flush failed', e)
        for (const { id } of batch) if (pending.has(id) || mustRefresh.has(id)) setTimeout(() => enqueue(id, 1), SLOW_RETRY_MS)
      }
    }
  } finally {
    flushing = false
  }
}

// ---------------------------------------------------------------- upsert + diff

const SCALARS = ['type', 'author', 'text', 'url', 'title', 'score', 'descendants', 'parent', 'poll', 'parts', 'dead', 'deleted']
const COLS = ['id', 'type', 'author', 'time', 'text', 'url', 'title', 'score', 'descendants', 'parent', 'poll', 'kids', 'parts', 'dead', 'deleted', 'first_seen', 'fetched_at', 'domain', 'site', 'root']

function normalize(it) {
  return {
    id: it.id,
    type: it.type ?? null,
    author: it.by ?? null,
    time: it.time ?? null,
    text: it.text ?? null,
    url: it.url ?? null,
    title: it.title ?? null,
    score: it.score ?? null,
    descendants: it.descendants ?? null,
    parent: it.parent ?? null,
    poll: it.poll ?? null,
    kids: it.kids?.length ? json(it.kids) : null,
    parts: it.parts?.length ? json(it.parts) : null,
    dead: !!it.dead,
    deleted: !!it.deleted,
    ...siteOf(it.url),
  }
}

// Columns whose change means rewriting the whole row; everything else is a cheap column update.
const HEAVY = new Set(['type', 'author', 'text', 'url', 'title', 'parent', 'poll'])
const REORDER_MIN_MS = 10 * 60_000 // a pure reorder of replies is stored at most this often per item

// Compare a stored row with a fetched one. Returns the change list, whether the row needs writing,
// and whether the write must replace the whole row.
function diffItem(old, n, ts) {
  if (!old) {
    const changes = [{ field: 'created', old: null, new: n.type }]
    for (const f of ['score', 'descendants', 'dead', 'deleted']) if (n[f]) changes.push({ field: f, old: null, new: n[f] })
    return { created: true, changes, write: true, heavy: true }
  }
  const changes = []
  for (const f of SCALARS) if (old[f] !== n[f]) changes.push({ field: f, old: old[f], new: n[f] })
  let write = changes.length > 0
  if (old.kids !== n.kids) {
    const a = old.kids ? JSON.parse(old.kids) : []
    const b = n.kids ? JSON.parse(n.kids) : []
    const sa = new Set(a)
    const sb = new Set(b)
    const add = b.filter((x) => !sa.has(x))
    const del = a.filter((x) => !sb.has(x))
    // A pure reorder is not logged (comment order shifts constantly) and is stored only now and then.
    if (add.length || del.length) {
      changes.push({ field: 'kids', old: null, new: json({ add, del }) })
      write = true
    } else if (ts - old.fetched_at >= REORDER_MIN_MS) write = true
  }
  return { created: false, changes, write, heavy: changes.some((c) => HEAVY.has(c.field)) }
}

const VOLATILE = [
  ['id', 'INTEGER'], ['score', 'INTEGER'], ['descendants', 'INTEGER'], ['kids', 'VARCHAR'],
  ['parts', 'VARCHAR'], ['dead', 'BOOLEAN'], ['deleted', 'BOOLEAN'], ['fetched_at', 'BIGINT'],
]

// Score, comment count, replies and flags change constantly; updating just those columns avoids
// rewriting the (large, rarely changing) text of every item.
async function updateVolatile(rows) {
  const k = VOLATILE.length
  const tuples = rows
    .map((_, i) => `(${VOLATILE.map(([, t], j) => `CAST($${i * k + j + 1} AS ${t})`).join(',')})`)
    .join(',')
  await run(
    `UPDATE items SET score = v.score, descendants = v.descendants, kids = v.kids, parts = v.parts,
       dead = v.dead, deleted = v.deleted, fetched_at = v.fetched_at
     FROM (VALUES ${tuples}) AS v(${VOLATILE.map(([c]) => c).join(',')}) WHERE items.id = v.id`,
    rows.flatMap((r) => VOLATILE.map(([c]) => r[c])),
  )
}

const placeholders = (nRows, nCols) =>
  Array.from({ length: nRows }, (_, i) => `(${Array.from({ length: nCols }, (__, j) => `$${i * nCols + j + 1}`).join(',')})`).join(',')

// The story each of these comments is under, for telling open pages which threads changed.
async function rootsOf(ids) {
  if (!ids.length) return new Map()
  const found = await wall(`SELECT id, coalesce(root, CASE WHEN parent IS NULL THEN id END) AS root FROM items WHERE id ${IN_IDS}`, { ids: json(ids) })
  return new Map(found.filter((r) => r.root != null).map((r) => [r.id, r.root]))
}

// Browser notifications are coalesced and flushed twice a second.
let outbox = { items: [], roots: new Set(), created: 0, fresh: 0, comments: 0 }

// Called with the items of each batch that were stored for the first time (replies.js listens).
const storedHooks = []
export const onStored = (fn) => storedHooks.push(fn)

const applyLock = new Mutex()
// The comment-tree crawl only adds ids to the fetch queue, so it runs after the lock is released.
async function applyBatch(batch) {
  const crawl = await applyLock.run(() => applyBatchLocked(batch))
  for (const quiet of [false, true]) {
    const ids = crawl.filter((c) => c.quiet === quiet).map((c) => c.id)
    if (ids.length) crawlKids(ids, quiet).catch((e) => log('crawl failed', e.message))
  }
}

async function applyBatchLocked(batch) {
  const ts = now()
  const fetched = new Map() // id -> { it, crawl }, later fetches of the same id win
  for (const { id, it, crawl } of batch) {
    if (!it) {
      // Not there yet (very new id) or purged. Retry recent ids a few times.
      const n = (nullRetries.get(id) ?? 0) + 1
      nullRetries.set(id, n)
      if (n <= 3 && id > remoteMax - 200) setTimeout(() => enqueue(id, 1), 3000)
      else {
        pending.delete(id) // HN has nothing under this id; do not hold the bookmark for it
        mustRefresh.delete(id)
        if (quietIds.delete(id)) gone.add(id)
      }
      continue
    }
    nullRetries.delete(id)
    fetched.set(id, { it, crawl: crawl || !!fetched.get(id)?.crawl })
  }
  if (!fetched.size) return []

  const olds = new Map(
    (await wall(`SELECT * FROM items WHERE id ${IN_IDS}`, { ids: json([...fetched.keys()]) })).map((r) => [r.id, r]),
  )

  const applied = []
  const fullRows = [] // new rows and rows whose text, title, url, ... changed
  const volatileRows = [] // everything else that changed
  const changeRows = []
  for (const [id, { it, crawl }] of fetched) {
    const n = normalize(it)
    const old = olds.get(id)
    const d = diffItem(old, n, ts)
    const quiet = quietIds.has(id)
    if (quiet && d.created) fill.stored++
    // first_seen 0 = not seen live (imported or backfilled)
    if (d.write) (d.heavy ? fullRows : volatileRows).push({ ...n, first_seen: old?.first_seen ?? (quiet ? 0 : ts), fetched_at: ts, root: old?.root ?? null })
    for (const c of quiet ? [] : d.changes) {
      if ((c.old ?? '') === '' && (c.new ?? '') === '') continue
      changeRows.push([ts, 'item', String(id), c.field, c.old == null ? null : String(c.old), c.new == null ? null : String(c.new)])
    }
    applied.push({ n, created: d.created, changes: d.changes, crawl, quiet })
  }

  if (fullRows.length) {
    await run(
      `INSERT OR REPLACE INTO items (${COLS.join(',')}) VALUES ${placeholders(fullRows.length, COLS.length)}`,
      fullRows.flatMap((r) => COLS.map((c) => r[c])),
    )
    itemCount += applied.filter((a) => a.created).length
    for (const w of fullRows) if (w.id > localMax) localMax = w.id
  }
  if (volatileRows.length) await updateVolatile(volatileRows)
  await linkRoots(
    applied.filter((a) => a.n.type === 'comment' && a.n.parent && olds.get(a.n.id)?.root == null).map((a) => ({ id: a.n.id, parent: a.n.parent })),
    applied.filter((a) => a.n.type && !olds.get(a.n.id)?.type).map((a) => a.n.id),
  )
  for (const id of fetched.keys()) {
    pending.delete(id) // stored
    mustRefresh.delete(id)
    quietIds.delete(id)
  }
  if (changeRows.length) {
    await run(
      `INSERT INTO hist.changes (ts,kind,id,field,old_value,new_value) VALUES ${placeholders(changeRows.length, 6)}`,
      changeRows.flat(),
    )
    lastChangeAt = ts
  }

  const changed = applied.filter((a) => a.changes.length > 0 && !a.quiet)
  const commentIds = changed.filter((a) => a.n.type === 'comment' || a.n.type === 'pollopt').map((a) => a.n.id)
  const roots = await rootsOf(commentIds)
  for (const a of changed) {
    const isComment = a.n.type === 'comment' || a.n.type === 'pollopt'
    const fresh = a.created && a.n.time && ts / 1000 - a.n.time < FRESH_SECONDS
    if (a.created) outbox.created++
    if (fresh) outbox.fresh++
    if (isComment) {
      outbox.comments++
      const root = roots.get(a.n.id)
      if (root) outbox.roots.add(root)
    } else {
      outbox.roots.add(a.n.id)
      if (outbox.items.length < 300) {
        outbox.items.push({
          id: a.n.id,
          type: a.n.type,
          score: a.n.score,
          descendants: a.n.descendants,
          title: a.n.title,
          dead: a.n.dead,
          deleted: a.n.deleted,
          created: a.created,
          fields: a.changes.map((c) => c.field),
        })
      }
    }
  }

  const created = applied.filter((a) => a.created).map((a) => a.n)
  if (created.length) for (const fn of storedHooks) await fn(created).catch((e) => log('stored hook failed', e.message))

  const newReplies = applied.filter((a) => a.created && !a.quiet && a.n.type === 'comment').map((a) => a.n.id)
  if (newReplies.length) await refetchUnlisted(1, `AND c.id ${IN_IDS}`, { ids: json(newReplies) })

  return applied.filter((a) => a.crawl).map((a) => ({ id: a.n.id, quiet: a.quiet }))
}

setInterval(() => {
  const o = outbox
  if (!o.items.length && !o.roots.size && !o.created && !o.comments) return
  outbox = { items: [], roots: new Set(), created: 0, fresh: 0, comments: 0 }
  hub.send('batch', { ts: now(), items: o.items, roots: [...o.roots], created: o.created, fresh: o.fresh, comments: o.comments })
}, 500)

// A reply is shown only through its parent's reply list, and HN's update notices do not always name the
// parent. Fetch again every parent that is missing one of the replies stored here.
async function refetchUnlisted(priority, where = '', params = {}) {
  const rows = await wall(
    `SELECT DISTINCT p.id FROM items c JOIN items p ON p.id = c.parent
     WHERE c.type = 'comment' AND NOT c.dead AND NOT c.deleted
       AND NOT coalesce(list_contains(CAST(p.kids AS INTEGER[]), c.id), false) ${where}`,
    params,
  )
  for (const { id } of rows) enqueue(id, priority)
  return rows.length
}

// Queue every kid under `startIds` that is not stored yet, level by level (stored kids are descended
// into without any network).
async function crawlKids(startIds, quiet = false) {
  let level = [...new Set(startIds)]
  let visited = 0
  while (level.length && visited < 50_000) {
    visited += level.length
    const rows = await wall(`SELECT kids FROM items WHERE id ${IN_IDS} AND kids IS NOT NULL`, { ids: json(level) })
    const kids = rows.flatMap((r) => JSON.parse(r.kids))
    if (!kids.length) return
    const have = new Set((await wall(`SELECT id FROM items WHERE id ${IN_IDS}`, { ids: json(kids) })).map((r) => r.id))
    const next = []
    for (const k of kids) {
      if (have.has(k)) next.push(k)
      else if (!quiet) enqueue(k, 2, true)
      else if (!gone.has(k) && !fill.capped) {
        quietIds.add(k)
        enqueue(k, 3, true)
      }
    }
    level = next
  }
}

// ---------------------------------------------------------------- users

const userQueue = new Set()
let userBusy = 0

export async function fetchUserNow(id) {
  const u = await getJSON(`user/${encodeURIComponent(id)}`)
  if (!u) throw new Error('User not found')
  const ts = now()
  const next = {
    created: u.created ?? null,
    karma: u.karma ?? null,
    about: u.about ?? null,
    submitted: u.submitted?.length ? json(u.submitted) : null,
  }
  const old = (await wall('SELECT karma, about, fetched_at FROM users WHERE id = $id', { id: u.id }))[0]
  await run('INSERT OR REPLACE INTO users VALUES ($id,$created,$karma,$about,$submitted,$ts,$ts)', { id: u.id, ...next, ts })
  const changes = []
  if (!old?.fetched_at) changes.push(['created', null, next.karma]) // first full profile
  else {
    if (old.karma !== next.karma) changes.push(['karma', old.karma, next.karma])
    if (old.about !== next.about) changes.push(['about', old.about, next.about])
  }
  if (changes.length) {
    await run(
      `INSERT INTO hist.changes (ts,kind,id,field,old_value,new_value) VALUES ${placeholders(changes.length, 6)}`,
      changes.flatMap(([f, o, n]) => [ts, 'user', u.id, f, o == null ? null : String(o), n == null ? null : String(n)]),
    )
  }
}

const noProfile = new Map() // name -> when HN last had no profile for it
/** Read a person's whole profile in the background (names that appear on screen and have none stored). */
export function queueProfile(name) {
  if (now() - (noProfile.get(name) ?? 0) < 86_400_000) return
  userQueue.add(name)
  pumpUsers()
}

function pumpUsers() {
  while (userBusy < 4 && userQueue.size) {
    const id = userQueue.values().next().value
    userQueue.delete(id)
    userBusy++
    fetchUserNow(id)
      .catch(() => noProfile.set(id, now()))
      .finally(() => {
        userBusy--
        pumpUsers()
      })
  }
}

// ---------------------------------------------------------------- feeds

const feedBusy = new Set()
const feedAgain = new Set()
const feedTimers = {}

function sameList(a, b) {
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function signalFeed(feed) {
  clearTimeout(feedTimers[feed])
  feedTimers[feed] = setTimeout(() => refreshFeed(feed), FEED_DEBOUNCE_MS)
}

async function refreshFeed(feed) {
  if (feedBusy.has(feed)) {
    feedAgain.add(feed)
    return
  }
  feedBusy.add(feed)
  try {
    const ids = await getJSON(FEEDS[feed])
    if (!Array.isArray(ids)) return
    const have = new Set((await wall(`SELECT id FROM items WHERE id ${IN_IDS}`, { ids: json(ids) })).map((r) => r.id))
    for (const id of ids) if (!have.has(id)) enqueue(id, 0, true)
    if (sameList(feeds[feed], ids)) return
    const ts = now()
    feeds[feed] = ids
    await run('INSERT OR REPLACE INTO feeds VALUES ($feed, $ids, $ts)', { feed, ids: json(ids), ts })
    if (RANK_HISTORY_FEEDS.has(feed)) {
      const last = (
        await wall('SELECT ids = CAST($ids AS INTEGER[]) AS same FROM hist.rank_snapshots WHERE feed = $feed ORDER BY ts DESC LIMIT 1', {
          feed,
          ids: json(ids),
        })
      )[0]
      if (!last?.same) {
        await run('INSERT INTO hist.rank_snapshots VALUES ($ts, $feed, CAST($ids AS INTEGER[]))', { ts, feed, ids: json(ids) })
      }
    }
    hub.send('feed', { feed, ts, ids })
    lastChangeAt = ts
  } catch (e) {
    log('refreshFeed', feed, e.message)
  } finally {
    feedBusy.delete(feed)
    if (feedAgain.delete(feed)) signalFeed(feed)
  }
}

function allListedIds() {
  const set = new Set()
  for (const ids of Object.values(feeds)) for (const id of ids ?? []) set.add(id)
  return set
}

// Safety net: re-read every list, refetch listed stories (scores), re-check comment trees.
async function reconcile(reason) {
  log('reconcile:', reason)
  await Promise.all(Object.keys(FEEDS).map(refreshFeed))
  for (const id of allListedIds()) enqueue(id, reason === 'reconnect' ? 0 : 2, true)
  // Again for recent replies, in case the parent was read before HN had listed them.
  await refetchUnlisted(2, 'AND c.first_seen > $since', { since: now() - 2 * RECONCILE_MS }).catch((e) => log('reply check failed', e.message))
}

// Replies listed by a stored item but not stored: fetch them, newest parents first, at the lowest priority
// and without history rows or notices. A fetched reply brings the replies it lists, so whole threads fill.
// A sweep over all parents is repeated until one finds nothing new; the saved position lets a restart carry on.
const FILL_CHUNK = 1_500 // parents looked at per step
const FILL_WAITING_MAX = 20_000 // do not queue more while this many wait
const FILL_MAX_SWEEPS = 10
const TOP = 2 ** 31 - 1
// The backfill stops for good once the main database file reaches this size (HN_FILL_MAX_GB, default 3).
const dbBytes = () => {
  try {
    return statSync(`${DATA_DIR}/hn.duckdb`).size
  } catch {
    return 0
  }
}
const overCap = () => dbBytes() >= fill.limitGb * 1024 ** 3
async function fillReplies() {
  if (await meta.get('fill_done')) {
    fill.done = true
    return
  }
  fill.running = true
  let cursor = Number(await meta.get('fill_cursor')) || TOP
  for (let sweeps = 0; sweeps < FILL_MAX_SWEEPS; sweeps++) {
    const fromTop = cursor >= TOP
    fill.sweep++
    let queued = 0
    for (;;) {
      const [{ lo }] = await wall('SELECT min(id) AS lo FROM (SELECT id FROM items WHERE id < $cursor AND kids IS NOT NULL ORDER BY id DESC LIMIT $n)', {
        cursor,
        n: FILL_CHUNK,
      })
      if (lo == null) break
      if (overCap()) {
        fill.capped = true
        break
      }
      const missing = await wall(
        `SELECT k.kid FROM (SELECT unnest(CAST(kids AS INTEGER[])) AS kid FROM items WHERE id >= $lo AND id < $cursor AND kids IS NOT NULL) k
         LEFT JOIN items i ON i.id = k.kid WHERE i.id IS NULL`,
        { lo, cursor },
      )
      for (const { kid } of missing) {
        if (gone.has(kid) || quietIds.has(kid) || inflight.has(kid)) continue
        quietIds.add(kid)
        enqueue(kid, 3, true)
        queued++
      }
      cursor = lo
      fill.cursor = lo
      await meta.set('fill_cursor', lo)
      while (queues[3].size > FILL_WAITING_MAX && !overCap()) await sleep(1000)
    }
    if (fill.capped) {
      queues[3].clear()
      quietIds.clear()
      log(`reply backfill stopped: database reached ${fill.limitGb} GB`)
      break
    }
    // Let the queue empty, so the next sweep sees what the recursion did not reach.
    const until = now() + 10 * 60_000
    while ((queues[3].size || quietIds.size) && now() < until) await sleep(2000)
    log(`reply backfill: sweep ${fill.sweep} queued ${queued}, ${fill.stored} stored so far`)
    cursor = TOP
    fill.cursor = null
    await meta.set('fill_cursor', TOP)
    if (fromTop && queued === 0) break
  }
  await meta.set('fill_done', now())
  fill.done = true
  fill.running = false
  log('reply backfill finished')
}

async function countMissing() {
  const [r] = await all(
    `SELECT count(*) AS n FROM (SELECT unnest(CAST(kids AS INTEGER[])) AS kid FROM items WHERE kids IS NOT NULL) k
     LEFT JOIN items i ON i.id = k.kid WHERE i.id IS NULL`,
  )
  fill.missing = r.n
}

// Rows imported from an older copy (first_seen 0) were never read again. Read each once, in id order, at
// the lowest priority; the position is saved so a restart carries on.
async function rereadImported() {
  if (await meta.get('reread_done')) return
  let cursor = Number(await meta.get('reread_cursor')) || 0
  let count = 0
  for (;;) {
    const rows = await wall('SELECT id FROM items WHERE first_seen = 0 AND id > $cursor ORDER BY id LIMIT $n', { cursor, n: REREAD_CHUNK })
    if (!rows.length) break
    const ids = rows.map((r) => r.id)
    for (const id of ids) {
      mustRefresh.add(id)
      enqueue(id, 2)
    }
    // Move on once all are stored, or after a while if only a few keep failing. Offline, this waits.
    const started = now()
    for (;;) {
      const left = ids.filter((id) => mustRefresh.has(id)).length
      if (!left || (left <= 20 && now() - started > 5 * 60_000)) break
      await sleep(500)
    }
    cursor = ids.at(-1)
    await meta.set('reread_cursor', cursor)
    count += ids.length
    if (count % 20_000 < ids.length) log(`re-read ${count} imported items this run, up to id ${cursor}`)
  }
  await meta.set('reread_done', now())
  log('finished re-reading imported items')
}

async function refreshSince(lostAt) {
  const rows = await wall('SELECT id FROM items WHERE time > $from ORDER BY id DESC LIMIT $limit', {
    from: Math.floor((lostAt - EDIT_WINDOW_MS) / 1000),
    limit: MAX_REFRESH,
  })
  log(`re-fetching ${rows.length} recent items`)
  for (const { id } of rows) {
    mustRefresh.add(id)
    enqueue(id, 2)
  }
}

// All the streams drop and return together, so their reconnects are handled once.
let lostAt = Infinity
let reconnectTimer = null
function reconnected(since) {
  lostAt = Math.min(lostAt, since)
  clearTimeout(reconnectTimer)
  reconnectTimer = setTimeout(() => {
    const since = lostAt
    lostAt = Infinity
    reconcile('reconnect')
    refreshSince(since).catch((e) => log('refresh failed', e.message))
  }, 5000)
}

// ---------------------------------------------------------------- streams

function startStream(name, path, onData) {
  const s = { connected: false, lastSeen: 0, everConnected: false, ctrl: null }
  streams.set(name, s)
  ;(async () => {
    let backoff = 1000
    for (;;) {
      s.ctrl = new AbortController()
      try {
        const res = await fetch(`${BASE}/${path}.json`, {
          headers: { Accept: 'text/event-stream' },
          signal: s.ctrl.signal,
        })
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
        s.connected = true
        const before = s.lastSeen
        s.lastSeen = now()
        const again = s.everConnected
        s.everConnected = true
        if (again) {
          log(`stream ${name} reconnected`)
          reconnected(before)
        }
        const reader = res.body.getReader()
        const dec = new TextDecoder()
        let buf = ''
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          s.lastSeen = now()
          backoff = 1000
          buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n')
          let i
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i)
            buf = buf.slice(i + 2)
            handleBlock(name, block, onData, s)
          }
        }
      } catch (e) {
        if (!s.ctrl.signal.aborted) log(`stream ${name} error:`, e.message)
      } finally {
        s.connected = false
      }
      await sleep(backoff)
      backoff = Math.min(backoff * 2, 30_000)
    }
  })()
}

function handleBlock(name, block, onData, s) {
  let event = 'message'
  let data = ''
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) data += line.slice(5).trim()
  }
  if (event === 'keep-alive') return
  if (event === 'cancel' || event === 'auth_revoked') {
    s.ctrl.abort()
    return
  }
  if (event !== 'put' && event !== 'patch') return
  try {
    onData(JSON.parse(data))
  } catch (e) {
    log(`bad event on ${name}:`, e.message)
  }
}

async function onUpdates(msg) {
  const gap = now() - lastUpdateAt
  if (gap > 10_000 && gap < 90_000) updateGaps = [...updateGaps.slice(-8), gap]
  lastUpdateAt = now()
  hub.send('status', getStatus())
  let items = []
  let profiles = []
  if (msg.path === '/') {
    items = msg.data?.items ?? []
    profiles = msg.data?.profiles ?? []
  } else if (msg.path === '/items') items = msg.data ?? []
  else if (msg.path === '/profiles') profiles = msg.data ?? []
  for (const id of items) enqueue(id, 1)
  if (profiles.length) {
    const known = await wall('SELECT id FROM users WHERE fetched_at > 0 AND id IN (SELECT unnest(CAST($names AS VARCHAR[])))', { names: json(profiles) })
    for (const r of known) userQueue.add(r.id)
    pumpUsers()
  }
}

// ---------------------------------------------------------------- maxitem scan

function saveBookmark() {
  const oldest = pending.values().next().value
  const next = oldest === undefined ? scanned : oldest - 1
  if (next <= bookmark) return
  const prev = bookmark
  bookmark = next
  return meta.set('scanned', next).catch((e) => {
    bookmark = prev
    throw e
  })
}

async function scanMaxItem() {
  try {
    remoteMax = await getJSON('maxitem')
    let stored = null // on the first scan after a start: ids already saved, which need no second fetch
    if (!scanned) {
      const saved = Number(await meta.get('scanned')) || 0
      const base = saved || remoteMax - START_LOOKBACK
      scanned = Math.max(base, remoteMax - MAX_CATCHUP)
      if (saved && remoteMax - saved > MAX_CATCHUP) log(`downtime gap ${remoteMax - saved} ids; scanning last ${MAX_CATCHUP} only`)
      const have = await wall('SELECT id FROM items WHERE id > $from AND id <= $to', { from: scanned, to: remoteMax })
      stored = new Set(have.map((r) => r.id))
    }
    for (let id = scanned + 1; id <= remoteMax; id++) {
      if (stored?.has(id)) continue
      pending.add(id)
      enqueue(id, 1)
    }
    scanned = Math.max(scanned, remoteMax)
    await saveBookmark()
  } catch (e) {
    log('maxitem', e.message)
  }
}

// ---------------------------------------------------------------- status

export function getStatus() {
  const ss = [...streams.values()]
  const allUp = ss.length > 0 && ss.every((s) => s.connected)
  const backlog = { high: queues[0].size, normal: queues[1].size, crawl: queues[2].size, fill: queues[3].size }
  const waiting = backlog.high + backlog.normal
  const lag = remoteMax && scanned ? Math.max(0, remoteMax - scanned) : 0
  const lastStreamAt = Math.max(0, ...ss.map((s) => s.lastSeen))
  let state = 'live'
  if (!allUp) state = ss.every((s) => !s.everConnected) && now() - startedAt < 20_000 ? 'connecting' : 'offline'
  else if (waiting > 25 || lag > 50) state = 'syncing'
  return {
    state,
    streams: Object.fromEntries([...streams].map(([k, s]) => [k, s.connected])),
    backlog,
    inflight: inflight.size,
    lag,
    remoteMax,
    localMax,
    items: itemCount,
    clients: hub.size(),
    lastChangeAt,
    lastUpdateAt,
    updateInterval: updateInterval(),
    fill: { ...fill, waiting: queues[3].size },
    tagging: tagSummary(),
    lastStreamAt,
    startedAt,
    now: now(),
  }
}

setInterval(() => hub.send('status', getStatus()), 2000)

// ---------------------------------------------------------------- on-demand (API)

const nowFetches = new Map()

export function getItemNow(id) {
  if (!nowFetches.has(id)) {
    const p = getJSON(`item/${id}`)
      .then(async (it) => {
        if (!it) return null
        await applyBatch([{ id, it, crawl: false }])
        return (await wall('SELECT * FROM items WHERE id = $id', { id }))[0]
      })
      .finally(() => nowFetches.delete(id))
    nowFetches.set(id, p)
  }
  return nowFetches.get(id)
}

// Fetch every id that is not stored yet (bounded concurrency), return when done or timed out.
export async function ensureItems(ids, { limit = 1500, timeoutMs = 8000, deadline = now() + timeoutMs } = {}) {
  if (!ids.length) return
  const have = new Set((await all(`SELECT id FROM items WHERE id ${IN_IDS}`, { ids: json(ids) })).map((r) => r.id))
  const missing = ids.filter((id) => !have.has(id)).slice(0, limit)
  if (!missing.length) return
  let i = 0
  const worker = async () => {
    while (i < missing.length && now() < deadline) {
      const id = missing[i++]
      try {
        await getItemNow(id)
      } catch {}
    }
  }
  await Promise.all(Array.from({ length: Math.min(16, missing.length) }, worker))
}

// ---------------------------------------------------------------- history pruning

async function pruneHistory() {
  if (!HISTORY_DAYS) return
  const c = now() - HISTORY_DAYS * 86_400_000
  await run('DELETE FROM hist.changes WHERE ts < $c', { c })
  await run('DELETE FROM hist.rank_snapshots WHERE ts < $c', { c })
}

// ---------------------------------------------------------------- start

export async function start() {
  const c = (await wall('SELECT count(*) AS n, max(id) AS m FROM items'))[0]
  itemCount = c.n
  localMax = c.m ?? 0
  for (const r of await wall('SELECT feed, ids FROM feeds')) {
    try {
      feeds[r.feed] = JSON.parse(r.ids)
    } catch {}
  }

  // Before anything overwrites it: when the previous run was last in touch with HN.
  const aliveAt = Number(await meta.get('alive_at')) || now()
  refreshSince(aliveAt).catch((e) => log('refresh failed', e.message))
  setInterval(() => {
    const s = streams.get('updates')
    if (s?.connected) meta.set('alive_at', s.lastSeen).catch(() => {})
  }, ALIVE_MS)

  for (const feed of Object.keys(FEEDS)) startStream(`feed:${feed}`, FEEDS[feed], () => signalFeed(feed))
  startStream('updates', 'updates', onUpdates)

  for (const feed of Object.keys(FEEDS)) refreshFeed(feed)
  scanMaxItem().then(() => {
    setInterval(scanMaxItem, MAXITEM_POLL_MS)
  })

  // Anything listed from a previous run: re-check the comment trees once the lists are loaded.
  setTimeout(() => reconcile('startup'), 5000)
  setInterval(() => reconcile('periodic'), RECONCILE_MS)

  setInterval(() => {
    for (const [name, s] of streams) {
      if (s.connected && now() - s.lastSeen > WATCHDOG_MS) {
        log(`watchdog: stream ${name} silent, reconnecting`)
        s.ctrl.abort()
      }
    }
  }, 10_000)

  if (HISTORY_DAYS) setInterval(pruneHistory, 3_600_000)
  refetchUnlisted(2)
    .then((n) => n && log(`re-fetching ${n} parents that are missing a reply`))
    .catch((e) => log('reply repair failed', e.message))
  rereadImported().catch((e) => log('re-reading imported items failed', e.message))
  fillReplies().catch((e) => log('reply backfill failed', e.message))
  countMissing().catch(() => {})
  setInterval(() => countMissing().catch(() => {}), 10 * 60_000)
  log('sync started')
}
