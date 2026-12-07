// One EventSource to /api/events shared by the whole app.
import { reactive } from 'vue'

const AUTO_KEY = 'hn-reader.live-updates'
const SIZE_KEY = 'hn-reader.size-by-points'
const TREND_KEY = 'hn-reader.trend-colors'
const MIN_KEY = 'hn-reader.min-points'
const ONLY_NEW_KEY = 'hn-reader.only-new-comments'
const SPARK_KEY = 'hn-reader.sparklines'
const KARMA_KEY = 'hn-reader.list-karma'

export const live = reactive({
  auto: localStorage.getItem(AUTO_KEY) !== '0', // the "Live updates" switch, on unless switched off before
  sizeByScore: localStorage.getItem(SIZE_KEY) === '1', // headline size follows the score (off unless switched on)
  trendColors: localStorage.getItem(TREND_KEY) === '1', // headline color follows the list trend (off unless switched on)
  minPoints: Math.max(0, Number(localStorage.getItem(MIN_KEY)) || 0), // story lists hide stories below this
  onlyNew: localStorage.getItem(ONLY_NEW_KEY) === '1', // story pages fold away what was already seen
  sparklines: localStorage.getItem(SPARK_KEY) !== '0', // tiny history lines next to points and comments
  listKarma: localStorage.getItem(KARMA_KEY) !== '0', // commenters' combined karma next to the comment count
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

export function setOnlyNew(on) {
  live.onlyNew = on
  localStorage.setItem(ONLY_NEW_KEY, on ? '1' : '0')
}

export function setMinPoints(n) {
  live.minPoints = Math.max(0, Math.floor(Number(n) || 0))
  localStorage.setItem(MIN_KEY, String(live.minPoints))
}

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

export const isSeen = (time) => !!live.seenAt && time <= live.seenAt
export const isUnseen = (time) => !!live.seenAt && time > live.seenAt

const batchFns = new Set()
const feedFns = new Set()
export const onBatch = (fn) => (batchFns.add(fn), () => batchFns.delete(fn))
export const onFeed = (fn) => (feedFns.add(fn), () => feedFns.delete(fn))

let started = false
export function startLive() {
  if (started) return
  started = true
  let opens = 0
  const es = new EventSource('/api/events')
  es.onopen = () => {
    live.connected = true
    if (opens++ > 0) live.epoch++
  }
  es.onerror = () => {
    live.connected = false
  }
  es.addEventListener('status', (e) => {
    live.status = JSON.parse(e.data)
    live.statusAt = Date.now()
  })
  es.addEventListener('seen', (e) => {
    live.seenAt = JSON.parse(e.data).at
  })
  es.addEventListener('batch', (e) => {
    const b = JSON.parse(e.data)
    batchFns.forEach((f) => f(b))
  })
  es.addEventListener('feed', (e) => {
    const f = JSON.parse(e.data)
    feedFns.forEach((fn) => fn(f))
  })
  setInterval(() => {
    const t = Date.now()
    live.now = t
  }, 1000)
}
