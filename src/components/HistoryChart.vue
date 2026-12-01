<script setup>
// Score and list ranking over time, from the server's change log and ranking snapshots.
// Two panels share one time axis; hovering shows the exact values at that moment.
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
const PAD = { l: 46, r: 14, t: 8, b: 22 }
const H_SCORE = 110
const H_RANK = 100
const GAP = 26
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
  const t0 = Math.min(d.score[0][0], ...lists.map((l) => l.pts[0][0]))
  const t1 = Math.max(Date.now(), d.score.at(-1)[0] + 1)
  const plotW = W - PAD.l - PAD.r
  const x = (t) => PAD.l + ((t - t0) / (t1 - t0)) * plotW
  const maxScore = niceMax(Math.max(...d.score.map((p) => p[1]), 1))
  const yTopScore = PAD.t
  const yBotScore = PAD.t + H_SCORE
  const ys = (v) => yBotScore - (v / maxScore) * H_SCORE
  const hasRank = lists.length > 0
  const yTopRank = yBotScore + GAP
  const yBotRank = yTopRank + H_RANK
  const yr = (r) => yTopRank + (Math.log(r) / Math.log(MAX_RANK)) * H_RANK // rank 1 at the top
  const bottom = hasRank ? yBotRank : yBotScore
  const height = bottom + PAD.b

  let score = `M${x(d.score[0][0])},${ys(d.score[0][1])}`
  for (const [t, v] of d.score.slice(1)) score += ` H${x(t)} V${ys(v)}`
  score += ` H${x(t1)}`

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
    if (open) path += ` H${x(t1)}`
    l.path = path
    l.best = Math.min(...l.pts.filter((p) => p[1] !== null).map((p) => p[1]))
  }

  const span = t1 - t0
  const xTicks = Array.from({ length: 5 }, (_, i) => {
    const t = t0 + (span * i) / 4
    return { x: x(t), label: fmtAxis(t, span), anchor: i === 0 ? 'start' : i === 4 ? 'end' : 'middle' }
  })
  return {
    score, lists, hasRank, maxScore, t0, t1, plotW, height, bottom, x, ys, yr, xTicks,
    yTopScore, yBotScore, yTopRank, yBotRank, points: d.score.length,
    peak: Math.max(...d.score.map((p) => p[1])),
    scoreSeries: d.score, commentSeries: d.descendants,
  }
})

function fmtAxis(t, span) {
  const d = new Date(t)
  return span < 36 * 3_600_000
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
const fmtFull = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })

const span = computed(() => {
  if (!model.value) return ''
  const mins = Math.round((model.value.t1 - model.value.t0) / 60000)
  return mins < 120 ? `${mins} min` : mins < 2880 ? `${Math.round(mins / 60)} h` : `${Math.round(mins / 1440)} days`
})

// Hover: a vertical line through both panels and a box with the values at that moment.
const wrap = ref(null)
const hover = ref(null) // { t, px }
const focus = ref(null) // list highlighted from the legend

function onMove(e) {
  const m = model.value
  if (!m || !wrap.value) return
  const rect = wrap.value.getBoundingClientRect()
  const px = ((e.clientX - rect.left) / rect.width) * W
  if (px < PAD.l || px > W - PAD.r) {
    hover.value = null
    return
  }
  hover.value = { px, t: m.t0 + ((px - PAD.l) / m.plotW) * (m.t1 - m.t0) }
}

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
    dotRanks: ranks.filter((r) => r.rank != null).map((r) => ({ ...r, x: h.px, y: m.yr(r.rank) })),
  }
})
</script>

<template>
  <section v-if="model" class="history">
    <h2>
      History
      <span class="muted">({{ model.points }} score changes over {{ span }}; hover for exact values)</span>
    </h2>

    <div ref="wrap" class="chart" @pointermove="onMove" @pointerleave="hover = null">
      <svg :viewBox="`0 0 ${W} ${model.height}`" role="img" aria-label="Score and list ranking over time">
        <!-- score panel -->
        <text :x="PAD.l" :y="model.yTopScore - 0" class="panel-title" dy="-1">Points</text>
        <g class="grid">
          <line v-for="v in [0, model.maxScore / 2, model.maxScore]" :key="v" :x1="PAD.l" :x2="W - PAD.r" :y1="model.ys(v)" :y2="model.ys(v)" />
        </g>
        <text v-for="v in [0, model.maxScore / 2, model.maxScore]" :key="`s${v}`" :x="PAD.l - 6" :y="model.ys(v) + 3" class="tick" text-anchor="end">{{ Math.round(v) }}</text>
        <path :d="model.score" class="score" :class="{ dim: focus }" />

        <!-- rank panel -->
        <template v-if="model.hasRank">
          <text :x="PAD.l" :y="model.yTopRank - 10" class="panel-title">Rank in each list (#1 is the top, so higher on the chart is better)</text>
          <g class="grid">
            <line v-for="r in RANK_TICKS" :key="r" :x1="PAD.l" :x2="W - PAD.r" :y1="model.yr(r)" :y2="model.yr(r)" />
          </g>
          <text v-for="r in RANK_TICKS" :key="`r${r}`" :x="PAD.l - 6" :y="model.yr(r) + 3" class="tick" text-anchor="end">#{{ r }}</text>
          <path
            v-for="l in model.lists"
            :key="l.feed"
            :d="l.path"
            :stroke="l.color"
            class="rank"
            :class="{ dim: focus && focus !== l.feed, strong: focus === l.feed }"
          />
        </template>

        <!-- time axis -->
        <line :x1="PAD.l" :x2="W - PAD.r" :y1="model.bottom" :y2="model.bottom" class="axis" />
        <text v-for="(t, i) in model.xTicks" :key="i" :x="t.x" :y="model.bottom + 14" class="tick" :text-anchor="t.anchor">{{ t.label }}</text>

        <!-- hover -->
        <g v-if="tip" class="hover">
          <line :x1="hover.px" :x2="hover.px" :y1="model.yTopScore" :y2="model.bottom" class="cursor" />
          <circle v-if="tip.dotScore" :cx="tip.dotScore.x" :cy="tip.dotScore.y" r="4" class="dot-score" />
          <circle v-for="d in tip.dotRanks" :key="d.feed" :cx="d.x" :cy="d.y" r="4" :fill="d.color" class="dot" />
        </g>
      </svg>

      <div v-if="tip" class="tip" :class="{ flip: tip.flip }" :style="{ left: tip.left + '%' }">
        <div class="tip-time">{{ tip.time }}</div>
        <div class="tip-row"><i class="swatch score-swatch"></i>Points <b>{{ tip.score ?? '–' }}</b></div>
        <div v-if="tip.comments != null" class="tip-row muted">Comments <b>{{ tip.comments }}</b></div>
        <div v-for="r in tip.ranks" :key="r.feed" class="tip-row">
          <i class="swatch" :style="{ background: r.color }"></i>{{ r.name }}
          <b>{{ r.rank != null ? '#' + r.rank : 'not listed' }}</b>
        </div>
      </div>
    </div>

    <div class="legend">
      <span class="key"><i class="swatch score-swatch"></i>Points (peak {{ model.peak }})</span>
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
