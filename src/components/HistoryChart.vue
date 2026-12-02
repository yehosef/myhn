<script setup>
// Score and list ranking over time, from the server's change log and ranking snapshots.
// Points (left axis) and comments (right axis) share the upper panel; list ranking is below, on the same
// time axis. Hovering shows the exact values at
// that moment. A long history shows a fixed 12-hour window: drag (or swipe sideways) to look back.
import { ref, computed, watch, onMounted } from 'vue'
import { fetchHistory } from '../api.js'

const props = defineProps({ id: Number, refresh: Number })
const data = ref(null)

async function load() {
  try {
    data.value = await fetchHistory(props.id)
  } catch {
    data.value = null
  }
}
onMounted(load)
watch(() => props.refresh, load)

const W = 720
const PAD = { l: 46, r: 46, t: 16, b: 22 }
const H_SCORE = 140
const H_RANK = 100
const GAP = 26
const WINDOW_MS = 12 * 3_600_000 // longer histories are panned through a window this wide
const COMMENT_COLOR = '#319795'
const LISTS = {
  top: { name: 'Top (front page)', color: '#2b6cb0' },
  best: { name: 'Best', color: '#2f855a' },
  new: { name: 'New', color: '#718096' },
  ask: { name: 'Ask HN', color: '#805ad5' },
  show: { name: 'Show HN', color: '#d69e2e' },
  jobs: { name: 'Jobs', color: '#b83280' },
}
const RANK_TICKS = [1, 3, 10, 30, 100, 500]
const MAX_RANK = 500

// Round up to two significant digits (628 → 630), for an axis maximum.
const roundUp = (v) => {
  const mag = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1)
  return Math.ceil(v / mag) * mag
}

// Value of a step series [[t, v], ...] at time t (null before the first point).
function at(points, t) {
  let lo = 0
  let hi = points.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (points[mid][0] <= t) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return found < 0 ? null : points[found][1]
}

const niceMax = (v) => {
  if (v <= 10) return Math.max(5, Math.ceil(v / 5) * 5)
  const mag = 10 ** Math.floor(Math.log10(v))
  return Math.ceil(v / mag) * mag
}

const model = computed(() => {
  const d = data.value
  if (!d || !d.score.length) return null
  const lists = Object.entries(d.ranks).map(([feed, pts]) => ({ feed, pts, ...LISTS[feed] }))
  const fullT0 = Math.min(d.score[0][0], ...lists.map((l) => l.pts[0][0]), ...(d.descendants.length ? [d.descendants[0][0]] : []))
  const fullT1 = Math.max(Date.now(), d.score.at(-1)[0] + 1)
  const pannable = fullT1 - fullT0 > WINDOW_MS * 1.05
  const maxOffset = pannable ? fullT1 - fullT0 - WINDOW_MS : 0
  const off = Math.min(Math.max(offset.value, 0), maxOffset)
  const t1 = fullT1 - off
  const t0 = pannable ? t1 - WINDOW_MS : fullT0
  const plotW = W - PAD.l - PAD.r
  const x = (t) => PAD.l + ((t - t0) / (t1 - t0)) * plotW
  const maxScore = niceMax(Math.max(...d.score.map((p) => p[1]), 1))
  const yTopScore = PAD.t
  const yBotScore = PAD.t + H_SCORE
  const ys = (v) => yBotScore - (v / maxScore) * H_SCORE
  const hasComments = d.descendants.length > 0
  // The comments axis is stretched so that its peak sits well below the points peak; with each axis simply
  // rounded to its own maximum the two lines often land exactly on top of each other.
  const peakComments = Math.max(...d.descendants.map((p) => p[1]), 1)
  const peakShare = Math.max(...d.score.map((p) => p[1]), 1) / maxScore
  const maxComments = roundUp(Math.max(peakComments / (peakShare * 0.65), 10))
  const yc = (v) => yBotScore - (v / maxComments) * H_SCORE // own scale, same panel as points
  const hasRank = lists.length > 0
  const yTopRank = yBotScore + GAP
  const yBotRank = yTopRank + H_RANK
  const yr = (r) => yTopRank + (Math.log(r) / Math.log(MAX_RANK)) * H_RANK // rank 1 at the top
  const bottom = hasRank ? yBotRank : yBotScore
  const height = bottom + PAD.b

  let score = `M${x(d.score[0][0])},${ys(d.score[0][1])}`
  for (const [t, v] of d.score.slice(1)) score += ` H${x(t)} V${ys(v)}`
  score += ` H${x(fullT1)}`
  let comments = ''
  if (hasComments) {
    comments = `M${x(d.descendants[0][0])},${yc(d.descendants[0][1])}`
    for (const [t, v] of d.descendants.slice(1)) comments += ` H${x(t)} V${yc(v)}`
    comments += ` H${x(fullT1)}`
  }

  for (const l of lists) {
    let path = ''
    let open = false
    for (const [t, r] of l.pts) {
      if (r === null) {
        if (open) path += ` H${x(t)}`
        open = false
      } else if (!open) {
        path += `${path ? ' ' : ''}M${x(t)},${yr(r)}`
        open = true
      } else path += ` H${x(t)} V${yr(r)}`
    }
    if (open) path += ` H${x(fullT1)}`
    l.path = path
    l.best = Math.min(...l.pts.filter((p) => p[1] !== null).map((p) => p[1]))
  }

  const span = t1 - t0
  const xTicks = Array.from({ length: 5 }, (_, i) => {
    const t = t0 + (span * i) / 4
    return { x: x(t), label: fmtAxis(t, span), anchor: i === 0 ? 'start' : i === 4 ? 'end' : 'middle' }
  })
  return {
    score, comments, hasComments, maxComments, lists, hasRank, maxScore, t0, t1, fullT0, fullT1, pannable, maxOffset, off, plotW, height, bottom, x, ys, yc, yr, xTicks,
    yTopScore, yBotScore, yTopRank, yBotRank, points: d.score.length,
    peak: Math.max(...d.score.map((p) => p[1])),
    scoreSeries: d.score, commentSeries: d.descendants,
  }
})

function fmtAxis(t, span) {
  const d = new Date(t)
  if (span < 12 * 3_600_000) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (span < 36 * 3_600_000) return d.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
const fmtFull = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })

const span = computed(() => {
  if (!model.value) return ''
  const mins = Math.round((model.value.fullT1 - model.value.fullT0) / 60000)
  return mins < 120 ? `${mins} min` : mins < 2880 ? `${Math.round(mins / 60)} h` : `${Math.round(mins / 1440)} days`
})

// Hover: a vertical line through both panels and a box with the values at that moment.
const wrap = ref(null)
const hover = ref(null) // { t, px }
const focus = ref(null) // list highlighted from the legend

// Panning: how far back from the latest data the window sits (ms). Dragging right moves back in time.
const offset = ref(0)
const drag = ref(null) // { x0, off0 }

function onDown(e) {
  const m = model.value
  if (!m?.pannable || (e.pointerType === 'mouse' && e.button !== 0)) return
  drag.value = { x0: e.clientX, off0: m.off }
  wrap.value.setPointerCapture?.(e.pointerId)
}
function onUp() {
  drag.value = null
}
// Trackpad swipes sideways; a plain vertical wheel still scrolls the page.
function onWheel(e) {
  const m = model.value
  if (!m?.pannable || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return
  e.preventDefault()
  const rect = wrap.value.getBoundingClientRect()
  const ms = ((-e.deltaX / rect.width) * W / m.plotW) * (m.t1 - m.t0)
  offset.value = Math.min(Math.max(m.off + ms, 0), m.maxOffset)
}
const clampOffset = (v) => Math.min(Math.max(v, 0), model.value?.maxOffset ?? 0)

function onMove(e) {
  const m = model.value
  if (!m || !wrap.value) return
  const rect = wrap.value.getBoundingClientRect()
  if (drag.value) {
    const ms = (((e.clientX - drag.value.x0) / rect.width) * W / m.plotW) * (m.t1 - m.t0)
    offset.value = clampOffset(drag.value.off0 + ms)
  }
  const px = ((e.clientX - rect.left) / rect.width) * W
  if (px < PAD.l || px > W - PAD.r) {
    hover.value = null
    return
  }
  hover.value = { px, t: m.t0 + ((px - PAD.l) / m.plotW) * (m.t1 - m.t0) }
}
const step = (dir) => (offset.value = clampOffset((model.value?.off ?? 0) + dir * WINDOW_MS * 0.5))
const thumb = computed(() => {
  const m = model.value
  if (!m?.pannable) return null
  const full = m.fullT1 - m.fullT0
  return { left: ((m.t0 - m.fullT0) / full) * 100, width: (WINDOW_MS / full) * 100 }
})

const tip = computed(() => {
  const m = model.value
  const h = hover.value
  if (!m || !h) return null
  const score = at(m.scoreSeries, h.t)
  const comments = at(m.commentSeries, h.t)
  const ranks = m.lists.map((l) => ({ feed: l.feed, name: l.name, color: l.color, rank: at(l.pts, h.t) }))
  return {
    time: fmtFull(h.t),
    score,
    comments,
    ranks,
    left: (h.px / W) * 100,
    flip: h.px > W * 0.6,
    dotScore: score == null ? null : { x: h.px, y: m.ys(score) },
    dotComments: comments == null || !m.hasComments ? null : { x: h.px, y: m.yc(comments) },
    dotRanks: ranks.filter((r) => r.rank != null).map((r) => ({ ...r, x: h.px, y: m.yr(r.rank) })),
  }
})
</script>

<template>
  <section v-if="model" class="history">
    <h2>
      History
      <span class="muted">({{ model.points }} score changes over {{ span }}; hover for exact values{{ model.pannable ? '; drag sideways to look back' : '' }})</span>
    </h2>

    <div
      ref="wrap"
      class="chart"
      :class="{ pannable: model.pannable, dragging: !!drag }"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onUp"
      @pointerleave="hover = null"
      @wheel="onWheel"
    >
      <svg :viewBox="`0 0 ${W} ${model.height}`" role="img" aria-label="Points, comments and list ranking over time">
        <defs>
          <clipPath :id="`plot-${id}`"><rect :x="PAD.l" :y="0" :width="model.plotW" :height="model.height" /></clipPath>
        </defs>
        <!-- points (left axis) and comments (right axis) -->
        <text :x="PAD.l" :y="model.yTopScore - 7" class="panel-title axis-points">Points</text>
        <text v-if="model.hasComments" :x="W - PAD.r" :y="model.yTopScore - 7" class="panel-title axis-comments" text-anchor="end">Comments</text>
        <g class="grid">
          <line v-for="f in [0, 0.5, 1]" :key="f" :x1="PAD.l" :x2="W - PAD.r" :y1="model.ys(model.maxScore * f)" :y2="model.ys(model.maxScore * f)" />
        </g>
        <text v-for="f in [0, 0.5, 1]" :key="`s${f}`" :x="PAD.l - 6" :y="model.ys(model.maxScore * f) + 3" class="tick axis-points" text-anchor="end">{{ Math.round(model.maxScore * f) }}</text>
        <template v-if="model.hasComments">
          <text v-for="f in [0, 0.5, 1]" :key="`c${f}`" :x="W - PAD.r + 6" :y="model.yc(model.maxComments * f) + 3" class="tick axis-comments">{{ Math.round(model.maxComments * f) }}</text>
        </template>
        <g :clip-path="`url(#plot-${id})`">
          <path v-if="model.hasComments" :d="model.comments" class="comments-line" :class="{ dim: focus }" />
          <path :d="model.score" class="score" :class="{ dim: focus }" />
        </g>

        <!-- rank panel -->
        <template v-if="model.hasRank">
          <text :x="PAD.l" :y="model.yTopRank - 10" class="panel-title">Rank in each list (#1 is the top, so higher on the chart is better)</text>
          <g class="grid">
            <line v-for="r in RANK_TICKS" :key="r" :x1="PAD.l" :x2="W - PAD.r" :y1="model.yr(r)" :y2="model.yr(r)" />
          </g>
          <text v-for="r in RANK_TICKS" :key="`r${r}`" :x="PAD.l - 6" :y="model.yr(r) + 3" class="tick" text-anchor="end">#{{ r }}</text>
          <g :clip-path="`url(#plot-${id})`">
            <path
              v-for="l in model.lists"
              :key="l.feed"
              :d="l.path"
              :stroke="l.color"
              class="rank"
              :class="{ dim: focus && focus !== l.feed, strong: focus === l.feed }"
            />
          </g>
        </template>

        <!-- time axis -->
        <line :x1="PAD.l" :x2="W - PAD.r" :y1="model.bottom" :y2="model.bottom" class="axis" />
        <text v-for="(t, i) in model.xTicks" :key="i" :x="t.x" :y="model.bottom + 14" class="tick" :text-anchor="t.anchor">{{ t.label }}</text>

        <!-- hover -->
        <g v-if="tip" class="hover">
          <line :x1="hover.px" :x2="hover.px" :y1="model.yTopScore" :y2="model.bottom" class="cursor" />
          <circle v-if="tip.dotScore" :cx="tip.dotScore.x" :cy="tip.dotScore.y" r="4" class="dot-score" />
          <circle v-if="tip.dotComments" :cx="tip.dotComments.x" :cy="tip.dotComments.y" r="4" class="dot-comments" />
          <circle v-for="d in tip.dotRanks" :key="d.feed" :cx="d.x" :cy="d.y" r="4" :fill="d.color" class="dot" />
        </g>
      </svg>

      <div v-if="tip" class="tip" :class="{ flip: tip.flip }" :style="{ left: tip.left + '%' }">
        <div class="tip-time">{{ tip.time }}</div>
        <div class="tip-row"><i class="swatch score-swatch"></i>Points <b>{{ tip.score ?? '–' }}</b></div>
        <div v-if="tip.comments != null" class="tip-row"><i class="swatch comments-swatch"></i>Comments <b>{{ tip.comments }}</b></div>
        <div v-for="r in tip.ranks" :key="r.feed" class="tip-row">
          <i class="swatch" :style="{ background: r.color }"></i>{{ r.name }}
          <b>{{ r.rank != null ? '#' + r.rank : 'not listed' }}</b>
        </div>
      </div>
    </div>

    <div v-if="model.pannable" class="panbar">
      <button :disabled="model.off >= model.maxOffset" @click="step(1)">‹ Earlier</button>
      <div class="pan-track" title="Where this window sits in the story's whole history"><i class="pan-thumb" :style="{ left: thumb.left + '%', width: thumb.width + '%' }"></i></div>
      <button :disabled="model.off <= 0" @click="step(-1)">Later ›</button>
      <button v-if="model.off > 0" @click="offset = 0">Latest</button>
    </div>

    <div class="legend">
      <span class="key"><i class="swatch score-swatch"></i>Points (peak {{ model.peak }})</span>
      <span v-if="model.hasComments" class="key"><i class="swatch comments-swatch"></i>Comments (now {{ model.commentSeries.at(-1)[1] }})</span>
      <span
        v-for="l in model.lists"
        :key="l.feed"
        class="key hoverable"
        @mouseenter="focus = l.feed"
        @mouseleave="focus = null"
      >
        <i class="swatch" :style="{ background: l.color }"></i>Rank in {{ l.name }} (best #{{ l.best }})
      </span>
    </div>
  </section>
</template>
