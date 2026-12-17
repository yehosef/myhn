<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted, onActivated, onDeactivated } from 'vue'
import { fetchFeed, FEEDS, PAGE_SIZE, SORTS, SHOWS, SHOW_TIPS, defaultSort, sortsFor, sortLink, domain } from '../api.js'
import Age from '../components/Age.vue'
import { live, onBatch, onFeed, setShow } from '../live.js'
import { titleSize } from '../size.js'
import { trendColor } from '../trend.js'
import Sparkline from '../components/Sparkline.vue'
import UserName from '../components/UserName.vue'
import SaveButtons from '../components/SaveButtons.vue'
import RowSummary from '../components/RowSummary.vue'
import { saved, remove, undo, markRead, error as saveError } from '../saved.js'
import SavePanel from '../components/SavePanel.vue'
import { panel, openPanel } from '../mine.js'
import { plural, setTitle, localHref, localLinks } from '../text.js'
import { sparks, loadSparks } from '../spark.js'
import { karmas, loadListKarma, shortNumber, karmaTip } from '../karma.js'
import { noteMarks } from '../marks.js'
import { markSeen } from '../seen.js'
import { useRouter } from 'vue-router'

// pane: this list is the left side of the two-pane Read later view, where a row is chosen instead of opened.
// q: search words (Saved and Read later only).
const props = defineProps({ feed: String, sort: String, tag: { type: String, default: '' }, q: { type: String, default: '' }, pane: Boolean, selected: Number })
const emit = defineEmits(['select', 'facets'])

// Sorted or filtered lists are rebuilt by the server, so live changes refetch instead of moving rows by hand.
const current = computed(() => props.sort || defaultSort(props.feed))
const own = computed(() => !!FEEDS[props.feed].own) // Read later or Saved
const sorted = computed(() => current.value !== defaultSort(props.feed))
const show = computed(() => (live.seenAt && !own.value ? live.show : 'all')) // without a mark everything is new
const filtered = computed(() => show.value !== 'all' || !!props.tag || !!props.q)
// A sorted or filtered list is rebuilt by the server, so any ranking change can alter it. Each story
// keeps the number it holds in the list itself (s.rank).
const reordered = computed(() => sorted.value || filtered.value)
// A chip narrows this list to one topic; the sort order is kept.
const tagLink = (t) => ({ query: { ...(props.sort ? { sort: props.sort } : {}), ...(props.q ? { q: props.q } : {}), tag: t } })
const noTagLink = computed(() => ({ query: { ...(props.sort ? { sort: props.sort } : {}), ...(props.q ? { q: props.q } : {}) } }))
// Own tags on a row link to that tag in Saved, wherever the row is.
const mineLink = (t) => (props.feed === 'saved' ? tagLink(t) : { path: '/saved', query: { tag: t } })

// Endless scroll: pages 1..n are loaded in order and shown as blocks, each with a sticky "Page N" label.
const pages = ref([]) // [{ page, ids, stories }]
const total = ref(0)
const loading = ref(true) // first page
const loadingMore = ref(false)
const error = ref('')
const waiting = ref(false) // updates exist that are not shown yet (switch off)
const flash = ref({})
const sentinel = ref(null)
const active = ref(true) // false while this list is cached behind another page
// The Sort and Show bar sticks under the header; the page numbers stick under the bar.
const bar = ref(null)
const barHeight = ref(30)
let barSizes = null
onMounted(() => {
  barSizes = new ResizeObserver(() => bar.value?.offsetHeight && (barHeight.value = bar.value.offsetHeight)) // 0 while cached
  barSizes.observe(bar.value)
})
onUnmounted(() => barSizes?.disconnect())

const maxPage = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))
const hasMore = computed(() => pages.value.length < maxPage.value)
const allStories = computed(() => pages.value.flatMap((p) => p.stories))
const hasStories = computed(() => allStories.value.length > 0)
defineExpose({ ids: computed(() => allStories.value.map((s) => s.id)) })
// Ask for history lines whenever the rows change; recently fetched ones are skipped.
watch(
  () => (live.sparklines && props.feed !== 'jobs' ? pages.value : null),
  (shown) => shown && loadSparks(allStories.value.map((s) => s.id)),
)

watch(
  () => (live.listKarma && props.feed !== 'jobs' ? pages.value : null),
  (shown) => shown && loadListKarma(allStories.value.filter((s) => s.descendants).map((s) => s.id)),
)

// Optional looks, each behind its own switch in the header.
function titleStyle(s) {
  const style = {}
  if (live.sizeByScore) style.fontSize = `${titleSize(s.score)}px`
  if (live.trendColors) {
    const c = trendColor(s.trend)
    if (c) style.color = c
  }
  return style
}
function rankTitle(s) {
  if (s.trend == null) return null
  const was = s.prevRank ? `was #${s.prevRank} about 45 minutes ago` : 'was not in this list 45 minutes ago'
  return `#${s.rank} in ${FEEDS[props.feed].title}, ${was}`
}

function flashStory(id) {
  flash.value = { ...flash.value, [id]: true }
  setTimeout(() => {
    const { [id]: _, ...rest } = flash.value
    flash.value = rest
  }, 1600)
}

let seq = 0
// (Re)load everything shown so far in one request, so all pages stay consistent with each other.
// keep: hold the rows already on screen, even ones that stopped being new (just opened, say).
async function load({ silent = false, keep = true } = {}) {
  const mine = ++seq
  if (!silent) loading.value = true
  error.value = ''
  try {
    const count = Math.max(1, pages.value.length)
    const held = keep && show.value !== 'all' ? allStories.value.map((s) => s.id) : []
    const d = await fetchFeed(props.feed, 1, current.value, count, show.value, held, props.tag, props.q)
    if (mine !== seq) return
    if (d.facets) emit('facets', d.facets)
    const before = new Map(allStories.value.map((s) => [s.id, s]))
    if (before.size) {
      for (const p of d.pages) {
        for (const s of p.stories) {
          const old = before.get(s.id)
          if (!old || old.score !== s.score) flashStory(s.id)
        }
      }
    }
    noteMarks(d.pages.flatMap((p) => p.stories), live.seenAt)
    pages.value = d.pages // same keys: stories animate to their new positions within a page
    total.value = d.total
    waiting.value = false
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
  nextTick(maybeMore)
}

async function loadMore() {
  if (loading.value || loadingMore.value || !hasMore.value || error.value) return
  const mine = seq
  const next = pages.value.length + 1
  loadingMore.value = true
  try {
    const held = show.value !== 'all' ? allStories.value.map((s) => s.id) : []
    const d = await fetchFeed(props.feed, next, current.value, 1, show.value, held, props.tag, props.q)
    if (mine !== seq) return
    // A list that shifted between requests can repeat a story: show each only once.
    const seen = new Set(allStories.value.map((s) => s.id))
    const p = d.pages[0]
    noteMarks(p.stories, live.seenAt)
    pages.value = [...pages.value, { ...p, stories: p.stories.filter((s) => !seen.has(s.id)) }]
    total.value = d.total
  } catch (e) {
    error.value = e.message
  } finally {
    loadingMore.value = false
  }
  nextTick(maybeMore)
}

// Load the next page when the end of the list is within a screen or so of the viewport.
function maybeMore() {
  if (!active.value || !sentinel.value || !hasMore.value) return
  if (sentinel.value.getBoundingClientRect().top < window.innerHeight + 800) loadMore()
}
let observer = null
onMounted(() => {
  observer = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && maybeMore(), { rootMargin: '800px 0px' })
  watch(sentinel, (el, old) => {
    if (old) observer.unobserve(old)
    if (el) observer.observe(el)
  }, { immediate: true })
})

// Refetch whatever is loaded; while this list is cached behind another page, do it on return instead.
let stale = false
function refresh(options = { silent: true }) {
  if (!active.value) stale = true
  else load(options)
}
onDeactivated(() => (active.value = false))
onActivated(() => {
  active.value = true
  if (stale || pages.value.length) load({ silent: true })
  stale = false
})

load()
const title = () => setTitle(FEEDS[props.feed].title)
title()
onActivated(title)
watch(() => live.epoch, () => refresh())
// Adding, Done, unsave and Undo change what the reader's own lists contain.
watch(
  () => saved.version,
  () => own.value && refresh(),
)
// Tags and notes edited in a row's panel change the tag column and what the filter and search match.
watch(
  () => panel.closed,
  () => own.value && refresh(),
)
// Clear all empties the whole list, not only the rows loaded.
async function clearAll() {
  const res = await fetch('/api/saved')
  remove((await res.json())[props.feed], props.feed)
}
function opened(s) {
  if (!own.value) return
  s.seen = true
  markRead(s.id)
}
// After one item is accepted from its panel, the next one waiting opens.
function nextToReview(s) {
  const list = allStories.value
  const at = list.findIndex((x) => x.id === s.id)
  const rest = [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0))]
  const next = rest.find((x) => x.id !== s.id && saved.review.has(x.id))
  if (next) openPanel(next.id)
}
// The whole row opens the discussion. Links and buttons in it keep their own job.
const router = useRouter()
const hasDiscussion = (s) => s.type !== 'job' || !s.url
function openRow(e, s) {
  if (props.pane) {
    if (e.button !== 0 || e.target.closest('button, .save-panel') || String(window.getSelection())) return
    if (e.metaKey || e.ctrlKey || e.shiftKey) return // links keep opening in a new tab
    e.preventDefault()
    s.seen = true
    return emit('select', s.id)
  }
  if (!hasDiscussion(s) || e.button > 1) return
  if (e.target.closest('a, button, input, textarea, label, .row-summary, .save-panel') || String(window.getSelection())) return
  opened(s)
  const to = `/item/${s.id}`
  if (e.metaKey || e.ctrlKey || e.button === 1) window.open(router.resolve(to).href, '_blank', 'noopener')
  else router.push(to)
}
// The first line of a summary, for a row of the two-pane list.
function tldr(state) {
  if (state.status === 'queued' || state.status === 'running') return 'Summarizing…'
  if (state.status === 'error') return 'Summary failed'
  const lines = (state.summary ?? '').split('\n')
  return (lines.find((l) => l.startsWith('TL;DR:')) ?? lines[0]).replace(/^TL;DR:\s*/, '')
}
async function doneHere() {
  if (await markSeen()) window.scrollTo(0, 0)
}
// Look again while a summary is being written.
let summaryTimer = null
watch(allStories, (list) => {
  clearTimeout(summaryTimer)
  if (list.some((s) => ['queued', 'running'].includes(s.summary?.status))) summaryTimer = setTimeout(() => refresh(), 4000)
})
onUnmounted(() => clearTimeout(summaryTimer))
// Starting over from the first page: another "Show" choice, or a new mark while one is in force.
function restart() {
  seq++
  pages.value = []
  total.value = 0
  if (active.value) window.scrollTo(0, 0)
  refresh({ silent: false, keep: false })
}
watch(() => live.show, restart)
// The server decides what is seen. The first value of the mark only arrives with the connection.
watch(
  () => live.seenAt,
  (at, old) => {
    if (old === null) noteMarks(allStories.value, at)
    if (live.show !== 'all') restart()
    else if (old !== null) refresh()
  },
)
// Switching on applies whatever piled up while it was off.
watch(
  () => live.auto,
  (on) => {
    if (on && waiting.value) refresh()
  },
)

let refreshTimer = null
const schedule = (ms) => {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => refresh(), ms)
}

// Scores and comment counts: in place when live, otherwise just note that something changed.
const offBatch = onBatch((b) => {
  if (!active.value) return
  const byId = new Map(allStories.value.map((s) => [s.id, s]))
  let changed = false
  for (const it of b.items) {
    const s = byId.get(it.id)
    if (!s) continue
    const scoreChanged = it.score != null && it.score !== s.score
    const countChanged = it.descendants != null && it.descendants !== s.descendants
    if (!scoreChanged && !countChanged && !it.title) continue
    if (live.auto) {
      if (scoreChanged) flashStory(s.id)
      if (it.score != null) s.score = it.score
      // Comments that arrive while the page is open are newer than the mark.
      if (countChanged && s.seen && it.descendants > s.descendants) s.newComments = (s.newComments ?? 0) + it.descendants - s.descendants
      if (it.descendants != null) s.descendants = it.descendants
      if (it.title) s.title = it.title
    } else if (scoreChanged || countChanged) changed = true
  }
  if (changed) waiting.value = true
  // Points and comments decide the order of these sorts, so a change can move rows.
  const orderChanged = b.items.some((it) => byId.has(it.id) && (it.score != null || it.descendants != null))
  if ((current.value === 'points' || current.value === 'comments') && orderChanged && live.auto) schedule(2000)
})

// Ranking changes: stories glide to their new rank when live, otherwise a refresh is offered.
const offFeed = onFeed((f) => {
  if (!active.value || f.feed !== props.feed || loading.value) return
  if (!reordered.value) {
    const cur = pages.value.flatMap((p) => p.ids)
    const next = f.ids.slice(0, cur.length)
    if (next.length === cur.length && next.every((id, i) => id === cur[i])) return
  }
  if (live.auto) schedule(250)
  else waiting.value = true
})
onUnmounted(() => {
  offBatch()
  offFeed()
  observer?.disconnect()
  clearTimeout(refreshTimer)
})
</script>

<template>
  <div ref="bar" class="listbar">
  <button v-if="waiting && !live.auto" class="changed" @click="load({ silent: true })">Updates available · click to refresh</button>

  <div v-if="tag" class="tag-filter">
    <template v-if="tag === '-'"><span class="tag on">To review</span></template>
    <template v-else>{{ feed === 'saved' ? 'Category' : own ? 'Tag' : 'Topic' }} <span class="tag on">{{ tag }}</span></template>
    <RouterLink :to="noTagLink" class="clear" title="Show every story again">✕ clear</RouterLink>
    <span class="muted">{{ total }} {{ feed === 'saved' ? (total === 1 ? 'item' : 'items') : `stor${total === 1 ? 'y' : 'ies'}` }} in this list</span>
  </div>

  <nav class="sortbar">
    Sort:
    <RouterLink v-for="k in sortsFor(feed)" :key="k" :to="sortLink(feed, k, tag, q)" :class="{ active: current === k }">{{ SORTS[k] }}</RouterLink>
    <button v-if="feed === 'later' && total" class="clear-all" @click="clearAll">Clear all</button>
    <span v-if="live.seenAt && !own" class="show" role="group" aria-label="Which stories to show">
      Show:
      <button
        v-for="(label, key) in SHOWS"
        :key="key"
        :class="{ active: live.show === key }"
        :aria-pressed="live.show === key"
        :title="SHOW_TIPS[key]"
        @click="setShow(key)"
      >{{ label }}</button>
    </span>
  </nav>

  <p v-if="saveError.text" class="error">{{ saveError.text }}</p>
  <p v-if="saved.removed?.kind === feed" class="undo-bar">
    Removed {{ saved.removed.ids.length === 1 ? '1 story' : `${saved.removed.ids.length} stories` }} · <button class="link" @click="undo">Undo</button>
  </p>
  </div>

  <p v-if="error && !hasStories" class="error">{{ error }}</p>
  <p v-else-if="loading" class="muted">Loading…</p>
  <p v-else-if="!hasStories && q" class="muted">Nothing here matches "{{ q }}"<template v-if="tag === '-'"> among items to review</template><template v-else-if="tag"> in "{{ tag }}"</template>. Search looks in titles, sites, authors, comment text, categories, notes and summaries.</p>
  <p v-else-if="!hasStories && tag === '-'" class="muted">All reviewed. <RouterLink :to="noTagLink">Show all saved</RouterLink></p>
  <p v-else-if="!hasStories && tag && own" class="muted">Nothing in this list is in "{{ tag }}". <RouterLink :to="noTagLink">Clear the tag</RouterLink></p>
  <p v-else-if="!hasStories && tag" class="muted">No story in this list has the topic "{{ tag }}". Stories get topics once they reach Top or are saved. <RouterLink :to="noTagLink">Clear the topic</RouterLink></p>
  <p v-else-if="!hasStories && show !== 'all'" class="muted">Nothing new here. <a href="#" @click.prevent="setShow('all')">Show all stories</a></p>
  <p v-else-if="!hasStories && feed === 'later'" class="muted">Nothing to read. Press the clock beside a story to queue it here; its article gets summarized.</p>
  <p v-else-if="!hasStories && feed === 'saved'" class="muted">Nothing saved. Press the bookmark beside a story or comment to keep it here.</p>
  <p v-else-if="!hasStories" class="muted">Nothing here yet. The first sync is still loading this list.</p>

  <template v-else>
    <section v-for="pg in pages" :key="pg.page" class="page-block">
      <div v-if="!pane" class="page-gutter"><span class="page-label" :style="{ top: `calc(var(--topbar, 40px) + ${barHeight + 4}px)` }" :title="`Page ${pg.page}`">{{ pg.page }}</span></div>
      <TransitionGroup tag="ol" name="flip" class="stories">
        <li v-for="s in pg.stories" :key="s.id" class="story" :class="{ clickable: pane || hasDiscussion(s), selected: pane && s.id === selected, flash: flash[s.id], seen: s.seen, unseen: live.seenAt && !s.seen, 'has-new': s.seen && s.newComments }" @click.capture="pane && openRow($event, s)" @click="pane || openRow($event, s)" @auxclick="$event.button === 1 && openRow($event, s)">
          <span v-if="!own" class="rank" :title="rankTitle(s)">{{ s.rank }}.</span>
          <div class="body">
            <div v-if="s.type === 'comment'" class="title comment-title">
              <RouterLink :to="`/item/${s.id}`" @click="opened(s)">Comment on {{ s.storyTitle ?? 'a story' }}</RouterLink>
            </div>
            <div v-else class="title" :style="titleStyle(s)">
              <a v-if="s.url && !localHref(s.url)" :href="s.url" target="_blank" rel="noopener" @click="opened(s)" @auxclick="opened(s)">{{ s.title }}</a>
              <RouterLink v-else :to="localHref(s.url ?? '') ?? `/item/${s.id}`" @click="opened(s)">{{ s.title ?? '[deleted]' }}</RouterLink>
              <span v-if="domain(s.url)" class="domain">({{ domain(s.url) }})</span>
            </div>
            <div v-if="s.type === 'comment' && s.text" class="saved-comment" v-html="localLinks(s.text)"></div>
            <div v-if="s.mine?.length || (live.tags && s.tags?.length)" class="tags" :title="s.tagNames?.length ? `About: ${s.tagNames.join(', ')}` : ''">
              <RouterLink v-for="t in s.mine ?? []" :key="`m-${t}`" :to="mineLink(t)" class="tag mine" :class="{ on: t === tag }" :title="`Everything saved in ${t}`">{{ t }}</RouterLink>
              <template v-if="live.tags">
                <RouterLink v-for="t in (s.tags ?? []).filter((x) => !s.mine?.includes(x))" :key="t" :to="tagLink(t)" class="tag" :class="{ mine: feed === 'saved', unsure: feed !== 'saved' && s.tagsUnsure, on: t === tag }" :title="`Only ${feed === 'saved' ? 'items' : 'stories'} about ${t} in ${FEEDS[feed].title}`">{{ t }}</RouterLink>
              </template>
            </div>
            <p v-if="s.note" class="row-note" :title="s.note">{{ s.note }}</p>
            <div class="meta">
              <template v-if="s.type !== 'job'">by <UserName :name="s.by" /></template>
              <Age :time="s.time" />
              <span v-if="s.goneOnHN" class="muted" title="Removed on Hacker News; this is the copy taken when you saved it"> · removed on HN</span>
              <span v-if="live.listKarma && s.descendants && karmas[s.id]?.discussion != null" class="karma" :title="karmaTip(karmas[s.id])">
                · {{ karmas[s.id].known < karmas[s.id].commenters ? '~' : '' }}{{ shortNumber(karmas[s.id].discussion) }} discussion karma
              </span>
            </div>
            <template v-if="feed === 'later' && s.summary">
              <p v-if="pane" class="pane-tldr">{{ tldr(s.summary) }}</p>
              <RowSummary v-else :id="s.id" :state="s.summary" @changed="refresh()" />
            </template>
          </div>
          <div v-if="s.type !== 'job' && s.type !== 'comment'" class="stats">
            <span class="stat">
              <span v-if="live.sparklines" class="line"><Sparkline :data="sparks[s.id]?.score" :current="s.score" kind="points" /></span>
              <span class="n"><span class="num">{{ (s.score ?? 0).toLocaleString() }}</span> {{ s.score === 1 ? 'point' : 'points' }}</span>
            </span>
            <span class="stat">
              <span v-if="live.sparklines" class="line"><Sparkline v-if="s.descendants" :data="sparks[s.id]?.comments" :current="s.descendants" kind="comments" /></span>
              <RouterLink class="n" :to="`/item/${s.id}`" @click="opened(s)"><span class="num">{{ s.descendants ? s.descendants.toLocaleString() : '' }}</span> {{ !s.descendants ? 'discuss' : s.descendants === 1 ? 'comment' : 'comments' }}<span v-if="s.newComments" class="new-count"> ({{ s.newComments }} new)</span></RouterLink>
            </span>
          </div>
          <SaveButtons :id="s.id" :done="feed === 'later'" :comment="s.type === 'comment'" :organize="feed === 'saved'" :ready="!!(s.tags?.length || s.mine?.length)" />
          <SavePanel v-if="feed === 'saved' && panel.id === s.id" :item="s" @accepted="nextToReview(s)" />
        </li>
      </TransitionGroup>
    </section>
    <div v-if="!own && !hasMore" class="page-end">
      <button class="seen-btn" title="Done for now: mark everything up to now as seen" @click="doneHere">Mark seen</button>
    </div>

    <div ref="sentinel" class="sentinel">
      <span v-if="error" class="error">{{ error }} · <a href="#" @click.prevent="error = ''; loadMore()">retry</a></span>
      <span v-else-if="hasMore">{{ loadingMore ? 'Loading more…' : '' }}</span>
      <span v-else>End of list · {{ total.toLocaleString() }} {{ feed === 'saved' ? (total === 1 ? 'item' : 'items') : total === 1 ? 'story' : 'stories' }}</span>
    </div>
  </template>
</template>
