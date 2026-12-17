// One process: live HN sync into DuckDB, JSON API, browser event stream, static Vue build.
import { statSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { all, get, IN_IDS, closeAll, noteUserWrite, DATA_DIR } from './db.js'
import { timeRequest } from './perf.js'
import { hub } from './hub.js'
import { summaryState, startSummary, summarizeLater } from './summary.js'
import { KINDS, savedIds, savedPage, savedRows, addSaved, removeSaved, restoreSaved, markRead, addMine, editMine, mineOf } from './saved.js'
import { startReplies, replyState, listReplies, markRepliesRead, setReplyUser } from './replies.js'
import { getSeen, setSeen, recordOpen, annotate, SHOW } from './seen.js'
import { sparks, MAX_IDS } from './spark.js'
import { commentKarma, listKarma, karmaOf, person } from './karma.js'
import { startTagging, addTags, tagStatus, setTagging, tagSoon } from './tags.js'
import { start, getStatus, getItemNow, ensureItems, fetchUserNow, enqueue, FEEDS, RANK_HISTORY_FEEDS } from './sync.js'

const PORT = Number(process.env.PORT || 9001)
const HOST = process.env.HN_HOST || '127.0.0.1' // this computer only; the reader has no password
// A request must be addressed to this computer by name. A web page that points its own domain at
// 127.0.0.1 (DNS rebinding) still sends that domain, and is turned away.
const OWN_NAMES = new Set(['localhost', '127.0.0.1', '[::1]'])
const DIST = process.env.HN_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const PAGE_SIZE = 30
const USER_TTL = 3_600_000

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

const pub = (r) => ({
  id: r.id,
  type: r.type,
  by: r.author,
  time: r.time,
  title: r.title,
  url: r.url,
  text: r.text,
  score: r.score,
  descendants: r.descendants,
  parent: r.parent,
  dead: !!r.dead,
  deleted: !!r.deleted,
})

// Whose saves, tags, notes and read state a request is about. One person until there are accounts.
const userOf = (req) => 1

// Automatic topics and names, then the reader's own tags, note and hidden topics.
const addAll = async (items, user) => addMine(await addTags(items, user), user)

const rowsByIds = (ids) => (ids.length ? all(`SELECT * FROM items WHERE id ${IN_IDS}`, { ids: JSON.stringify(ids) }) : [])

// ------------------------------------------------------------------ feeds

// Trend = how far a story moved in this list compared with TREND_WINDOW_MS ago, from the ranking
// snapshots. Climbing is positive, sliding is negative. Full color is a 4x change in position (which
// is what shows near the top) or TREND_PLACES places moved (which is what shows further down),
// whichever is larger. Skipped for "new" and "jobs", where position only reflects age.
const TREND_WINDOW_MS = 45 * 60_000
const TREND_FULL = Math.log(4)
const TREND_PLACES = 15
const TREND_FEEDS = new Set(['top', 'best', 'ask', 'show'])

async function trendFor(feed, pageIds, rankOf) {
  const out = new Map()
  if (!TREND_FEEDS.has(feed)) return out
  const old = await all(
    `SELECT unnest(ids) AS id, unnest(range(1, len(ids) + 1)) AS rank
     FROM (SELECT ids FROM hist.rank_snapshots WHERE feed = $feed AND ts <= $ts ORDER BY ts DESC LIMIT 1)`,
    { feed, ts: Date.now() - TREND_WINDOW_MS },
  )
  if (!old.length) return out
  const before = new Map(old.map((r) => [r.id, r.rank]))
  pageIds.forEach((id) => {
    const now = rankOf.get(id)
    const was = before.get(id) ?? old.length + 1 // not listed then: counts as having just arrived
    const byRatio = (Math.log(was) - Math.log(now)) / TREND_FULL
    const byPlaces = (was - now) / TREND_PLACES
    const t = Math.max(-1, Math.min(1, Math.abs(byRatio) > Math.abs(byPlaces) ? byRatio : byPlaces))
    out.set(id, { trend: Math.round(t * 100) / 100, prevRank: before.get(id) ?? null })
  })
  return out
}

// Sort orders for any story list. Ties keep the list's own order. 'rank' is the feed's own ranking.
const SORTS = {
  points: (a, b) => (b.score ?? -1) - (a.score ?? -1),
  comments: (a, b) => (b.descendants ?? -1) - (a.descendants ?? -1),
  new: (a, b) => b.time - a.time,
  old: (a, b) => a.time - b.time,
}

// A request covers `count` consecutive pages starting at `page`; the result is split per page so the
// browser can keep appending (endless scroll) or refresh everything it has loaded in one call.
const MAX_PAGES = 40
const pagesOf = (page, chunks) => chunks.map((c, i) => ({ page: page + i, ...c }))

// show: 'new' or 'activity' (see seen.js) leaves out the rest. keep: ids already on the reader's screen,
// which stay even if they no longer qualify, so a row does not vanish after being opened.
async function feedPage(user, feed, page, sort = 'rank', count = 1, show = null, keep = new Set(), tag = null) {
  const row = await get('SELECT ids, updated_at FROM feeds WHERE feed = $feed', { feed })
  if (!row) return { feed, pageSize: PAGE_SIZE, sort, total: 0, updatedAt: 0, pages: [{ page, ids: [], stories: [] }] }
  const ranking = JSON.parse(row.ids)
  const rankOf = new Map(ranking.map((id, i) => [id, i + 1]))
  const offset = (page - 1) * PAGE_SIZE
  const span = count * PAGE_SIZE
  const live = (r) => !r.dead && !r.deleted
  let rows
  let total = ranking.length
  const wanted = SHOW[show]
  if (SORTS[sort] || wanted || tag) {
    // Sorting and filtering need every item of the list (at most 500, normally all stored already).
    await ensureItems(ranking, { timeoutMs: 8000 })
    let list = (await rowsByIds(ranking)).filter((r) => live(r)).map(pub)
    if (wanted) list = (await annotate(list, user, feed)).filter((s) => wanted(s) || keep.has(s.id))
    if (tag) list = (await addAll(list, user)).filter((s) => s.tags?.includes(tag) || s.mine?.includes(tag))
    list.sort((a, b) => (SORTS[sort]?.(a, b) || 0) || rankOf.get(a.id) - rankOf.get(b.id))
    total = list.length
    rows = list.slice(offset, offset + span)
  } else {
    const ids = ranking.slice(offset, offset + span)
    await ensureItems(ids, { timeoutMs: 5000 })
    const byId = new Map((await rowsByIds(ids)).map((r) => [r.id, pub(r)]))
    rows = ids.map((id) => byId.get(id)).filter(Boolean)
  }
  const trends = await trendFor(feed, rows.map((r) => r.id), rankOf)
  const chunks = []
  for (let i = 0; i < count; i++) {
    const part = rows.slice(i * PAGE_SIZE, (i + 1) * PAGE_SIZE)
    const stories = part.filter(live).map((r) => ({ ...r, rank: rankOf.get(r.id), ...(trends.get(r.id) ?? {}) }))
    chunks.push({ ids: part.map((r) => r.id), stories })
  }
  const shown = chunks.flatMap((c) => c.stories)
  await annotate(shown, user, feed)
  await addAll(shown, user)
  return { feed, pageSize: PAGE_SIZE, sort, total, updatedAt: row.updated_at, pages: pagesOf(page, chunks) }
}

// ------------------------------------------------------------------ the reader's own lists

// Read later and Saved. Their own order is latest addition first; a row is "seen" once opened from here.
// Saved also holds comments. A row whose item is gone from the local copy, or was removed on HN, shows the
// copy taken when it was saved. Searching, counting tags and paging happen in saved.js; only the rows on
// the requested pages are read and annotated here.
async function savedFeed(user, kind, page, sort, count = 1, tag = null, q = '') {
  const { ids, total, facets } = await savedPage(user, kind, { sort, tag, q, offset: (page - 1) * PAGE_SIZE, limit: count * PAGE_SIZE })
  const shown = (await savedRows(user, kind, ids)).map((r) => {
    const gone = r.id == null || !!r.deleted || !!r.dead
    const base = r.id == null ? { id: r.saved_id, type: r.saved_type } : pub(r)
    return {
      ...base,
      by: base.by ?? r.saved_author,
      time: base.time ?? r.saved_time,
      title: base.title ?? r.saved_title,
      url: base.url ?? r.saved_url,
      text: base.text ?? r.saved_text,
      dead: false,
      deleted: false,
      goneOnHN: gone,
      storyId: r.story_id,
      storyTitle: r.story_title,
      savedAt: r.added_at,
      read: !!r.read_at,
    }
  })
  await annotate(shown, user)
  for (const s of shown) s.seen = s.read
  await addAll(shown, user)
  const chunks = []
  for (let i = 0; i < count; i++) {
    const part = shown.slice(i * PAGE_SIZE, (i + 1) * PAGE_SIZE)
    chunks.push({ ids: part.map((s) => s.id), stories: part })
  }
  if (kind === 'later') for (const s of shown) if (s.url) s.summary = await summaryState(s.id)
  return { feed: kind, pageSize: PAGE_SIZE, sort, total, facets, updatedAt: Date.now(), pages: pagesOf(page, chunks) }
}

// GET: the reader's own tags, note and hidden topics on one item, with completions and suggestions.
// POST: one change ({ addTag | removeTag | hideTag | showTag | note | accept: true }).
async function mineApi(req, server, id) {
  const user = userOf(req)
  if (req.method === 'GET') return json({ ...(await mineOf(user, id)), ...(await topicsOf(user, id)) })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  if (!localOnly(req, server)) return json({ error: 'This can only be changed from the computer running the reader' }, 403)
  const body = await req.json().catch(() => ({}))
  const change = {}
  for (const k of ['addTag', 'removeTag', 'hideTag', 'showTag', 'note']) if (typeof body[k] === 'string') change[k] = body[k]
  if (body.accept === true) change.accept = true
  if (!Object.keys(change).length) return json({ error: 'nothing to change' }, 400)
  try {
    await editMine(user, id, change)
  } catch (e) {
    return json({ error: e.message }, 400)
  }
  return json({ ...(await mineOf(user, id)), ...(await topicsOf(user, id)) })
}
const topicsOf = async (user, id) => {
  const [s] = await addTags([{ id }], user)
  const tagged = !!(await get('SELECT 1 AS x FROM tagged WHERE item_id = $id', { id }))
  return { tags: s.tags ?? [], tagNames: s.tagNames ?? [], tagsUnsure: !!s.tagsUnsure, tagged }
}

// GET: which stories are on the lists. POST adds, undoes a removal, or notes a read; DELETE removes.
async function savedApi(req, server) {
  const user = userOf(req)
  if (req.method === 'GET') return json(await savedIds(user))
  if (!localOnly(req, server)) return json({ error: 'This can only be changed from the computer running the reader' }, 403)
  const body = await req.json().catch(() => ({}))
  const valid = (id) => Number.isInteger(id) && id > 0 && id < 2 ** 31
  if (req.method === 'POST' && body.read && valid(body.id)) {
    await markRead(user, body.id)
    return json({ ok: true })
  }
  const ids = Array.isArray(body.ids) ? body.ids : [body.id]
  if (!KINDS.includes(body.kind) || !ids.length || !ids.every(valid)) return json({ error: 'kind and id required' }, 400)
  if (req.method === 'DELETE') await removeSaved(user, ids, body.kind)
  else if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  else if (body.undo) await restoreSaved(user, ids, body.kind)
  else {
    try {
      await addSaved(user, ids[0], body.kind)
    } catch (e) {
      return json({ error: e.message }, 400)
    }
    tagSoon() // topics within seconds, inside the tagging limits
  }
  // Summaries for Read later start by themselves (they spend Claude usage, hence the check above).
  if (req.method === 'POST' && body.kind === 'later') await summarizeLater()
  return json({ ok: true })
}

// ------------------------------------------------------------------ item + comment tree

async function itemTree(id) {
  const root = (await get('SELECT * FROM items WHERE id = $id', { id })) ?? (await getItemNow(id))
  if (!root) return null
  const rootNode = { ...pub(root), children: [] }
  const nodes = new Map([[root.id, rootNode]])
  let level = [root]
  let budget = 1500 // on-demand network fetches for a thread that is not stored yet
  const deadline = Date.now() + 6000 // one time limit for the whole tree, not per level
  let incomplete = false
  for (let depth = 0; depth < 80 && level.length; depth++) {
    const kidIds = level.flatMap((r) => (r.kids ? JSON.parse(r.kids) : []))
    if (!kidIds.length) break
    let kidRows = await rowsByIds(kidIds)
    if (kidRows.length < kidIds.length && budget > 0 && Date.now() < deadline) {
      const before = kidRows.length
      await ensureItems(kidIds, { limit: budget, deadline })
      kidRows = await rowsByIds(kidIds)
      budget -= kidRows.length - before
    }
    if (kidRows.length < kidIds.length) incomplete = true
    const byId = new Map(kidRows.map((r) => [r.id, r]))
    const next = []
    for (const r of level) {
      if (!r.kids) continue
      for (const kid of JSON.parse(r.kids)) {
        const c = byId.get(kid)
        if (!c) continue
        const node = { ...pub(c), children: [] }
        // Flagged and deleted comments stay only as a placeholder over their replies.
        if (c.deleted || c.dead) node.text = null
        if (c.dead) node.by = null
        nodes.get(r.id).children.push(node)
        nodes.set(c.id, node)
        next.push(c)
      }
    }
    level = next
  }
  const prune = (n) => {
    n.children = n.children.filter((c) => {
      prune(c)
      return !((c.deleted || c.dead) && c.children.length === 0)
    })
  }
  prune(rootNode)
  // Return what exists now; the crawler fills in the rest and the page refetches on the live event.
  if (incomplete) enqueue(root.id, 0, true)
  return rootNode
}

// ------------------------------------------------------------------ history

async function itemHistory(id) {
  const row = await get('SELECT first_seen, time FROM items WHERE id = $id', { id })
  if (!row) return null
  const score = []
  const descendants = []
  const since = Math.max(0, (row.time ?? 0) * 1000 - 86_400_000) // nothing about it is older; skips the history before it
  const points = await all(
    `SELECT ts, field, CAST(new_value AS INTEGER) AS v FROM hist.changes
     WHERE ts >= $since AND kind = 'item' AND id = $id AND field IN ('score','descendants') ORDER BY ts`,
    { id: String(id), since },
  )
  for (const r of points) (r.field === 'score' ? score : descendants).push([r.ts, r.v])
  const ranks = {}
  const from = Math.max(0, (row.time ?? 0) * 1000 - 3_600_000)
  for (const feed of RANK_HISTORY_FEEDS) {
    // list_position is 1-based and NULL when the story is not in that snapshot.
    const snaps = await all(
      'SELECT ts, list_position(ids, $id) AS rank FROM hist.rank_snapshots WHERE feed = $feed AND ts >= $from ORDER BY ts',
      { id, feed, from },
    )
    const pts = []
    let prev = null
    let seen = false
    for (const s of snaps) {
      const rank = s.rank ?? null
      if (rank !== prev && (rank !== null || seen)) pts.push([s.ts, rank])
      if (rank !== null) seen = true
      prev = rank
    }
    if (pts.length) ranks[feed] = pts
  }
  const changes = await all(
    `SELECT ts, field, old_value AS "old", new_value AS "new" FROM hist.changes
     WHERE ts >= $since AND kind = 'item' AND id = $id AND field NOT IN ('score','descendants') ORDER BY ts DESC LIMIT 50`,
    { id: String(id), since },
  )
  return { id, firstSeen: row.first_seen, score, descendants, ranks, changes }
}

// ------------------------------------------------------------------ users

async function userPage(user, id) {
  let u = await get('SELECT * FROM users WHERE id = $id', { id })
  if (!u || Date.now() - u.fetched_at > USER_TTL) {
    try {
      await fetchUserNow(id)
    } catch (e) {
      if (!u?.fetched_at) throw e // a row with only a karma number is no profile
    }
    u = await get('SELECT * FROM users WHERE id = $id', { id })
  }
  const submitted = u.submitted ? JSON.parse(u.submitted) : []
  const sample = submitted.slice(0, 100)
  await ensureItems(sample, { timeoutMs: 6000 })
  const byId = new Map((await rowsByIds(sample)).map((r) => [r.id, r]))
  const stories = sample
    .map((i) => byId.get(i))
    .filter((r) => r && r.type === 'story' && r.title && !r.dead && !r.deleted) // HN serves bare stubs for removed stories
    .map(pub)
  await annotate(stories, user)
  await addAll(stories, user)
  return { id: u.id, created: u.created, karma: u.karma, about: u.about, submittedCount: submitted.length, stories }
}

// ------------------------------------------------------------------ routing

// Actions that change stored state or spend money: only from this computer and this site's own pages.
// The JSON content type cannot be sent across sites without the browser asking first.
const localOnly = (req, server) => {
  const ip = server.requestIP(req)?.address
  const origin = req.headers.get('origin')
  const sameSite = !origin || (URL.canParse(origin) && new URL(origin).host === req.headers.get('host'))
  const isJson = req.headers.get('content-type')?.startsWith('application/json')
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip) && sameSite && !!isJson
}

const idsParam = (url) =>
  (url.searchParams.get('ids') ?? '')
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0 && n < 2 ** 31)
    .slice(0, MAX_IDS)
const pageParam = (url) => Math.max(1, Number(url.searchParams.get('page')) || 1)
const countParam = (url) => Math.min(MAX_PAGES, Math.max(1, Number(url.searchParams.get('pages')) || 1))
const tagParam = (url) => {
  const t = url.searchParams.get('tag')
  return t && /^[a-z0-9-]{1,40}$/.test(t) ? t : null
}
const keepParam = (url) => new Set((url.searchParams.get('keep') ?? '').split(',').slice(0, MAX_IDS).map(Number))

async function api(req, url, server) {
  const p = url.pathname
  let m
  if (req.method !== 'GET' && req.method !== 'HEAD') noteUserWrite()
  if (p === '/api/replies') return json(await listReplies())
  if (p === '/api/replies/user' || p === '/api/replies/read') {
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
    if (!localOnly(req, server)) return json({ error: 'This can only be changed from the computer running the reader' }, 403)
    const body = await req.json().catch(() => ({}))
    if (p === '/api/replies/read') {
      const ids = Array.isArray(body.ids) ? body.ids : []
      if (!ids.length || !ids.every((id) => Number.isInteger(id) && id > 0 && id < 2 ** 31)) return json({ error: 'ids required' }, 400)
      return json(await markRepliesRead(ids))
    }
    const name = typeof body.name === 'string' ? body.name.trim() : null
    if (name === null || (name && !/^[A-Za-z0-9_-]{2,32}$/.test(name))) return json({ error: 'That is not a Hacker News username' }, 400)
    try {
      return json(await setReplyUser(name))
    } catch (e) {
      return json({ error: e.message }, 400)
    }
  }
  if (p === '/api/status') return json(getStatus())
  if (p === '/api/stats') {
    const [c, sn] = await Promise.all([get('SELECT count(*) AS n FROM hist.changes'), get('SELECT count(*) AS n FROM hist.rank_snapshots')])
    // used_blocks vs free_blocks over time shows whether the files grow or reuse their space.
    const db = await all('SELECT database_name AS name, used_blocks, free_blocks, total_blocks, block_size FROM pragma_database_size()')
    const byFeed = await all('SELECT feed, count(*) AS n FROM hist.rank_snapshots GROUP BY feed ORDER BY feed')
    return json({ ...getStatus(), changes: c.n, snapshots: sn.n, snapshotsByFeed: Object.fromEntries(byFeed.map((r) => [r.feed, r.n])), db })
  }
  if (p === '/api/changes') {
    const limit = Math.min(500, Number(url.searchParams.get('limit')) || 100)
    return json(
      await all(
        `SELECT ts, kind, id, field, old_value AS "old", new_value AS "new" FROM hist.changes ORDER BY ts DESC LIMIT $limit`,
        { limit },
      ),
    )
  }
  if (p === '/api/tagging') {
    if (req.method === 'GET') return json(await tagStatus())
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
    if (!localOnly(req, server)) return json({ error: 'This can only be changed from the computer running the reader' }, 403)
    const body = await req.json().catch(() => ({}))
    await setTagging(!!body.on)
    return json(await tagStatus())
  }
  if (p === '/api/seen') {
    if (req.method === 'GET') return json(await getSeen(userOf(req)))
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
    if (!localOnly(req, server)) return json({ error: 'This can only be changed from the computer running the reader' }, 403)
    const body = await req.json().catch(() => ({}))
    return json(await setSeen(userOf(req), body.at))
  }
  if (p === '/api/opened') {
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
    if (!localOnly(req, server)) return json({ error: 'This can only be changed from the computer running the reader' }, 403)
    const id = Number((await req.json().catch(() => ({}))).id)
    if (!Number.isInteger(id) || id <= 0 || id >= 2 ** 31) return json({ error: 'id required' }, 400)
    return json(await recordOpen(userOf(req), id))
  }
  if (p === '/api/spark') return json(await sparks(idsParam(url)))
  if (p === '/api/karma') return json(await listKarma(idsParam(url)))
  if (p === '/api/people') return json(await karmaOf((url.searchParams.get('names') ?? '').split(',')))
  if (p === '/api/person') {
    const found = await person(url.searchParams.get('name') ?? '')
    return found ? json(found) : json({ error: 'not found' }, 404)
  }
  if (p === '/api/saved') return savedApi(req, server)
  if ((m = p.match(/^\/api\/mine\/(\d+)$/))) {
    const id = Number(m[1])
    if (!(id > 0 && id < 2 ** 31)) return json({ error: 'id required' }, 400)
    return mineApi(req, server, id)
  }
  if ((m = p.match(/^\/api\/feed\/(later|saved)$/))) {
    const q = (url.searchParams.get('q') ?? '').slice(0, 200)
    return json(await savedFeed(userOf(req), m[1], pageParam(url), url.searchParams.get('sort'), countParam(url), tagParam(url), q))
  }
  if ((m = p.match(/^\/api\/feed\/(\w+)$/))) {
    if (!FEEDS[m[1]]) return json({ error: 'unknown feed' }, 404)
    const sort = url.searchParams.get('sort')
    const show = url.searchParams.get('show')
    return json(await feedPage(userOf(req), m[1], pageParam(url), SORTS[sort] ? sort : 'rank', countParam(url), show, keepParam(url), tagParam(url)))
  }
  if ((m = p.match(/^\/api\/item\/(\d+)\/summary$/))) {
    const id = Number(m[1])
    if (req.method !== 'POST') return json(await summaryState(id))
    // Starting a summary spends Claude usage: only from this computer and only from this site's own pages.
    if (!localOnly(req, server)) {
      return json({ error: 'Summaries can only be started from the computer running the reader' }, 403)
    }
    const body = await req.json().catch(() => ({}))
    try {
      return json(await startSummary(id, { force: !!body.force }))
    } catch (e) {
      return json({ error: e.message }, 400)
    }
  }
  if ((m = p.match(/^\/api\/item\/(\d+)\/karma$/))) return json(await commentKarma(Number(m[1])))
  if ((m = p.match(/^\/api\/item\/(\d+)\/history$/))) {
    const h = await itemHistory(Number(m[1]))
    return h ? json(h) : json({ error: 'not found' }, 404)
  }
  if ((m = p.match(/^\/api\/item\/(\d+)$/))) {
    const tree = await itemTree(Number(m[1]))
    if (tree) await addAll([tree], userOf(req))
    return tree ? json(tree) : json({ error: 'not found' }, 404)
  }
  if ((m = p.match(/^\/api\/user\/([^/]+)$/))) {
    try {
      return json(await userPage(userOf(req), decodeURIComponent(m[1])))
    } catch {
      return json({ error: 'not found' }, 404)
    }
  }
  return json({ error: 'not found' }, 404)
}

function serveStatic(pathname) {
  const rel = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '')
  const file = join(DIST, rel)
  if (file.startsWith(DIST)) {
    try {
      if (statSync(file).isFile()) {
        const immutable = rel.startsWith('/assets/')
        return new Response(Bun.file(file), {
          headers: { 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' },
        })
      }
    } catch {}
  }
  // History-mode routes (/top, /item/123, ...) all get the app shell.
  return new Response(Bun.file(join(DIST, 'index.html')), { headers: { 'Cache-Control': 'no-cache' } })
}

// The server is node:http, because the event stream needs to see how much is waiting to be sent to each
// browser (see hub.js). Everything else is written against Request and Response and converted here.
const addresses = new WeakMap() // Request -> the caller's IP
const peer = { requestIP: (req) => ({ address: addresses.get(req) }) }
const MAX_BODY = 1024 * 1024

async function toRequest(req, url) {
  let body
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const parts = []
    let size = 0
    for await (const part of req) {
      if ((size += part.length) > MAX_BODY) return null
      parts.push(part)
    }
    body = Buffer.concat(parts)
  }
  const headers = new Headers()
  for (let i = 0; i < req.rawHeaders.length; i += 2) headers.append(req.rawHeaders[i], req.rawHeaders[i + 1])
  const request = new Request(url, { method: req.method, headers, body })
  addresses.set(request, req.socket.remoteAddress)
  return request
}

async function handle(req, url) {
  if (url.pathname.startsWith('/api/')) return timeRequest(req, url.pathname, DATA_DIR, () => api(req, url, peer))
  return serveStatic(url.pathname)
}

const server = createServer(async (req, res) => {
  const host = `http://${req.headers.host}`
  let out
  let pathname = req.url
  try {
    if (!URL.canParse(host) || !OWN_NAMES.has(new URL(host).hostname) || !req.url.startsWith('/')) out = json({ error: 'Open the reader as http://localhost' }, 403)
    else {
      const url = new URL(host + req.url)
      pathname = url.pathname
      if (pathname === '/api/events') {
        const user = userOf(req)
        return hub.sse(res, user, [['status', getStatus()], ['seen', await getSeen(user)], ['replies', await replyState()]])
      }
      const request = await toRequest(req, url)
      out = request ? await handle(request, url) : json({ error: 'request too large' }, 413)
    }
  } catch (e) {
    console.error(new Date().toISOString(), 'request failed', pathname, e)
    out = json({ error: 'internal error' }, 500)
  }
  try {
    const data = Buffer.from(await out.arrayBuffer())
    res.writeHead(out.status, { ...Object.fromEntries(out.headers), 'Content-Length': data.length })
    res.end(req.method === 'HEAD' ? undefined : data)
  } catch (e) {
    console.error(new Date().toISOString(), 'response failed', pathname, e)
    res.destroy()
  }
})
server.on('error', (e) => {
  console.error(new Date().toISOString(), 'server failed', e)
  process.exit(1)
})
await new Promise((ready) => server.listen(PORT, HOST, ready))

process.on('unhandledRejection', (e) => console.error(new Date().toISOString(), 'unhandledRejection', e))
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    await closeAll()
    process.exit(0)
  })
}

await startReplies()
await start()
// Read-later summaries left over from before, or held back by the daily limit.
const catchUpSummaries = () => summarizeLater().catch((e) => console.error(new Date().toISOString(), 'read-later summaries', e.message))
catchUpSummaries()
setInterval(catchUpSummaries, 3_600_000)
startTagging().catch((e) => console.error(new Date().toISOString(), 'tagging did not start', e.message))
console.log(`hn-reader listening on http://localhost:${server.address().port}`)
