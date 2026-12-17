// Talks to the local server (server/index.js), which keeps HN mirrored in SQLite.
export const FEEDS = {
  top: { title: 'Top' },
  new: { title: 'New' },
  best: { title: 'Best' },
  ask: { title: 'Ask' },
  show: { title: 'Show' },
  jobs: { title: 'Jobs' },
  // The reader's own lists: no HN ranking, ordered by when a story was added.
  later: { title: 'Read later', own: true },
  saved: { title: 'Saved', own: true },
}

export const PAGE_SIZE = 30

// Sort orders offered on story lists. 'rank' is an HN list's own order, 'added' that of the reader's lists.
export const SORTS = {
  rank: 'Rank',
  added: 'Added',
  points: 'Points',
  comments: 'Comments',
  new: 'Newest',
  old: 'Oldest',
}
export const defaultSort = (feed) => (FEEDS[feed]?.own ? 'added' : 'rank')
// Jobs have neither points nor comments.
export const sortsFor = (feed) =>
  Object.keys(SORTS).filter((k) => k !== (FEEDS[feed]?.own ? 'rank' : 'added') && !(feed === 'jobs' && (k === 'points' || k === 'comments')))
// Choosing a sort order keeps the topic filter.
export const sortLink = (feed, key, tag, q) => ({ query: { ...(key === defaultSort(feed) ? {} : { sort: key }), ...(tag ? { tag } : {}), ...(q ? { q } : {}) } })
export const SHOWS = { all: 'All', new: 'New stories', activity: 'Anything new' }
export const SHOW_TIPS = { all: 'Every story', new: 'Only stories you have not seen', activity: 'Unseen stories, and seen ones with new comments' }

async function get(path) {
  const res = await fetch(`/api${path}`)
  if (!res.ok) throw new Error(res.status === 404 ? 'Not found' : `Server error ${res.status}`)
  return res.json()
}

async function post(path, body) {
  const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Server error ${res.status}`)
  return data
}

export const getSummary = (id) => get(`/item/${id}/summary`)
export const startSummary = (id, force = false) => post(`/item/${id}/summary`, { force })
// pages: how many consecutive pages to return from `page`; the result is { pages: [{ page, ids, stories }], total, ... }.
// show: 'all', 'new' or 'activity'. keep: ids to hold on screen even if they no longer qualify.
// q: search words, for the reader's own lists. Their result also carries facets: { mine, topics }, each [{ tag, n }].
export const fetchFeed = (feed, page, sort, pages = 1, show = 'all', keep = [], tag = '', q = '') =>
  get(`/feed/${feed}?page=${page}&pages=${pages}&sort=${sort}&show=${show}${keep.length ? `&keep=${keep.join(',')}` : ''}${tag ? `&tag=${encodeURIComponent(tag)}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`)
export const recordOpen = (id) => post('/opened', { id }) // { prev }: unix seconds of the visit before, or 0
export const fetchItem = (id) => get(`/item/${id}`) // item with its nested comment tree
export const fetchKarma = (id) => get(`/item/${id}/karma`) // { discussion, perPerson, total, comments, commenters, known }
export const fetchHistory = (id) => get(`/item/${id}/history`)
export const setTagging = (on) => post('/tagging', { on }) // switch tagging of new Top stories on or off
export const fetchUser = (id) => get(`/user/${encodeURIComponent(id)}`)

export function domain(url) {
  if (!url) return ''
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export function timeAgo(unixSeconds) {
  return agoSeconds(Math.floor(Date.now() / 1000 - unixSeconds))
}

// Compact duration for the gap between a reply and what it replies to: "45s", "1m 45s", "2h 5m", "3d 4h".
export function gapSeconds(s) {
  s = Math.max(0, Math.round(s))
  if (s < 60) return `${s}s`
  const parts = [
    ['d', 86400],
    ['h', 3600],
    ['m', 60],
    ['s', 1],
  ]
  const out = []
  for (const [u, secs] of parts) {
    const n = Math.floor(s / secs)
    if (n) out.push(`${n}${u}`)
    s -= n * secs
    if (out.length === 2) break
  }
  return out.join(' ')
}

export function agoSeconds(s) {
  const units = [
    ['year', 31536000],
    ['month', 2592000],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ]
  for (const [name, secs] of units) {
    const n = Math.floor(s / secs)
    if (n >= 1) return `${n} ${name}${n > 1 ? 's' : ''} ago`
  }
  return s < 5 ? 'just now' : `${s}s ago`
}
