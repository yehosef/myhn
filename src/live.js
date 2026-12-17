// One EventSource to /api/events, shared by the whole app and by every open tab of it.
import { reactive, toRaw } from 'vue'

const AUTO_KEY = 'hn-reader.live-updates'
const SIZE_KEY = 'hn-reader.size-by-points'
const TREND_KEY = 'hn-reader.trend-colors'
const SHOW_KEY = 'hn-reader.show'
const ONLY_NEW_KEY = 'hn-reader.only-new-comments'
const SPARK_KEY = 'hn-reader.sparklines'
const KARMA_KEY = 'hn-reader.list-karma'
const NAME_KARMA_KEY = 'hn-reader.name-karma'
const TAGS_KEY = 'hn-reader.topic-tags'

export const live = reactive({
  auto: localStorage.getItem(AUTO_KEY) !== '0', // the "Live updates" switch, on unless switched off before
  sizeByScore: localStorage.getItem(SIZE_KEY) === '1', // headline size follows the score (off unless switched on)
  trendColors: localStorage.getItem(TREND_KEY) === '1', // headline color follows the list trend (off unless switched on)
  show: ['new', 'activity'].includes(localStorage.getItem(SHOW_KEY)) ? localStorage.getItem(SHOW_KEY) : 'all', // what story lists show
  onlyNew: localStorage.getItem(ONLY_NEW_KEY) === '1', // story pages fold away what was already seen
  sparklines: localStorage.getItem(SPARK_KEY) !== '0', // tiny history lines next to points and comments
  listKarma: localStorage.getItem(KARMA_KEY) !== '0', // commenters' combined karma next to the comment count
  nameKarma: localStorage.getItem(NAME_KARMA_KEY) !== '0', // karma next to member names
  tags: localStorage.getItem(TAGS_KEY) !== '0', // topic tags under story titles
  replies: null, // { user, unread }: replies to the owner on HN
  seenAt: null, // unix seconds: stories and comments older than this are "seen"; 0 = never marked
  connected: false, // browser <-> local server
  status: null, // last status event from the server (HN <-> server)
  statusAt: 0,
  epoch: 0, // bumps on every reconnect so views can refetch what they missed
  now: Date.now(),
})

export function setSizeByScore(on) {
  live.sizeByScore = on
  localStorage.setItem(SIZE_KEY, on ? '1' : '0')
}

export function setTrendColors(on) {
  live.trendColors = on
  localStorage.setItem(TREND_KEY, on ? '1' : '0')
}

export function setSparklines(on) {
  live.sparklines = on
  localStorage.setItem(SPARK_KEY, on ? '1' : '0')
}

export function setListKarma(on) {
  live.listKarma = on
  localStorage.setItem(KARMA_KEY, on ? '1' : '0')
}

export function setTags(on) {
  live.tags = on
  localStorage.setItem(TAGS_KEY, on ? '1' : '0')
}

export function setNameKarma(on) {
  live.nameKarma = on
  localStorage.setItem(NAME_KARMA_KEY, on ? '1' : '0')
}

export function setOnlyNew(on) {
  live.onlyNew = on
  localStorage.setItem(ONLY_NEW_KEY, on ? '1' : '0')
}

export function setShow(value) {
  live.show = value
  localStorage.setItem(SHOW_KEY, value)
}
localStorage.removeItem('hn-reader.min-points') // the old minimum-points box

export function setAuto(on) {
  live.auto = on
  localStorage.setItem(AUTO_KEY, on ? '1' : '0')
}

// Marks everything up to now as seen (or restores `at`). Resolves to { at, prev }.
export async function setSeen(at) {
  const res = await fetch('/api/seen', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(at == null ? {} : { at }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Server error ${res.status}`)
  live.seenAt = data.at
  return data
}

const batchFns = new Set()
const feedFns = new Set()
export const onBatch = (fn) => (batchFns.add(fn), () => batchFns.delete(fn))
export const onFeed = (fn) => (feedFns.add(fn), () => feedFns.delete(fn))

let started = false
let opened = false // this tab has had a live connection, so a new one means something may have been missed
let channel = null // to the other tabs, when they share one connection
const STREAM_EVENTS = ['status', 'seen', 'batch', 'feed', 'replies']

// One thing that happened on the live connection, whether this tab holds it or another one does.
function apply(type, data) {
  if (type === 'open') {
    live.connected = true
    if (opened) live.epoch++
    opened = true
  } else if (type === 'down') {
    live.connected = false
  } else if (type === 'status') {
    live.status = data
    live.statusAt = Date.now()
  } else if (type === 'seen') {
    live.seenAt = data.at
  } else if (type === 'replies') {
    live.replies = data
  } else if (type === 'batch') {
    batchFns.forEach((f) => f(data))
  } else if (type === 'feed') {
    feedFns.forEach((f) => f(data))
  } else if (type === 'now') {
    // what a tab that has just joined is told, having missed the events so far
    if (data.connected) live.connected = opened = true
    if (data.status) {
      live.status = data.status
      live.statusAt = data.statusAt
    }
    if (data.seenAt != null) live.seenAt = data.seenAt
    if (data.replies) live.replies = data.replies
  }
}

function openStream(emit) {
  const es = new EventSource('/api/events')
  es.onopen = () => emit('open')
  es.onerror = () => emit('down')
  for (const type of STREAM_EVENTS) es.addEventListener(type, (e) => emit(type, JSON.parse(e.data)))
}

// A browser allows about six connections to one address, and a live connection stays open. So the
// tabs share one: whichever holds the lock opens it and passes everything on to the others. When
// that tab goes away the lock moves to another, which opens its own.
function shareStream() {
  let holder = false
  channel = new BroadcastChannel('hn-reader.live')
  channel.onmessage = ({ data: m }) => {
    if (m.type !== 'hello') return apply(m.type, m.data)
    if (!holder) return
    const { connected, statusAt, seenAt } = live
    const status = toRaw(live.status) // a reactive proxy cannot be posted
    channel.postMessage({ type: 'now', data: { connected, status, statusAt, seenAt, replies: toRaw(live.replies) } })
  }
  navigator.locks.request('hn-reader.live', () => {
    holder = true
    openStream((type, data) => {
      apply(type, data)
      channel.postMessage({ type, data })
    })
    return new Promise(() => {}) // held until the tab closes
  })
  channel.postMessage({ type: 'hello' })
}

export function startLive() {
  if (started) return
  started = true
  if (navigator.locks && window.BroadcastChannel) shareStream()
  else openStream(apply)
  setInterval(() => {
    live.now = Date.now()
  }, 1000)
}
