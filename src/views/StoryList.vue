<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted, onActivated, onDeactivated } from 'vue'
import { fetchFeed, FEEDS, PAGE_SIZE, SORTS, defaultSort, sortsFor, domain, timeAgo } from '../api.js'
import { live, onBatch, onFeed, setMinPoints, isSeen, isUnseen } from '../live.js'
import { titleSize } from '../size.js'
import { trendColor } from '../trend.js'
import ListManager from '../components/ListManager.vue'
import Sparkline from '../components/Sparkline.vue'
import { sparks, loadSparks } from '../spark.js'
import { karmas, loadListKarma, shortNumber } from '../karma.js'
import { follows, mutes } from '../follows.js'

const props = defineProps({ feed: String, sort: String })

// Sorted or filtered lists are rebuilt by the server, so live changes refetch instead of moving rows by hand.
const current = computed(() => props.sort || defaultSort(props.feed))
const sorted = computed(() => current.value !== defaultSort(props.feed))
const filtered = computed(() => (live.minPoints > 0 && props.feed !== 'jobs') || mutes.state.list.length > 0)
// Sorted or filtered lists are rebuilt by the server, so the position numbers are not HN ranks.
const reordered = computed(() => sorted.value || filtered.value)
const sortLink = (key) => ({ query: key === defaultSort(props.feed) ? {} : { sort: key } })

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

const maxPage = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))
const hasMore = computed(() => pages.value.length < maxPage.value)
const allStories = computed(() => pages.value.flatMap((p) => p.stories))
const hasStories = computed(() => allStories.value.length > 0)
// Ask for history lines whenever the rows change; recently fetched ones are skipped.
watch(
  () => (live.sparklines && props.feed !== 'jobs' ? pages.value : null),
  (shown) => shown && loadSparks(allStories.value.map((s) => s.id)),
)

watch(
  () => (live.listKarma && props.feed !== 'jobs' ? pages.value : null),
  (shown) => shown && loadListKarma(allStories.value.filter((s) => s.descendants).map((s) => s.id)),
)
const karmaTip = (k) =>
  `Comment karma: ${k.total.toLocaleString()} from ${k.commenters.toLocaleString()} people, each counted once${k.known < k.commenters ? ` (${k.known} looked up so far)` : ''}`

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
  if (s.trend == null) return reordered.value ? `#${s.rank} in ${FEEDS[props.feed].title}` : null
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
async function load({ silent = false } = {}) {
  const mine = ++seq
  if (!silent) loading.value = true
  error.value = ''
  try {
    const count = Math.max(1, pages.value.length)
    const d = await fetchFeed(props.feed, 1, current.value, live.minPoints, count)
    if (mine !== seq) return
    const before = new Map(allStories.value.map((s) => [s.id, s]))
    if (before.size) {
      for (const p of d.pages) {
        for (const s of p.stories) {
          const old = before.get(s.id)
          if (!old || old.score !== s.score) flashStory(s.id)
        }
      }
    }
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
    const d = await fetchFeed(props.feed, next, current.value, live.minPoints, 1)
    if (mine !== seq) return
    // A list that shifted between requests can repeat a story: show each only once.
    const seen = new Set(allStories.value.map((s) => s.id))
    const p = d.pages[0]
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
function refresh({ silent = true } = {}) {
  if (!active.value) stale = true
  else load({ silent })
}
onDeactivated(() => (active.value = false))
onActivated(() => {
  active.value = true
  if (stale || pages.value.length) load({ silent: true })
  stale = false
})

load()
watch(() => live.epoch, () => refresh())
// Following and unfollowing changes what the Following list contains.
watch(() => follows.key(), () => props.feed === 'follows' && refresh())
// Muting or unmuting changes every list.
watch(() => mutes.key(), () => refresh())
// A new minimum starts the list again from the first page.
watch(
  () => live.minPoints,
  () => {
    seq++
    pages.value = []
    total.value = 0
    window.scrollTo(0, 0)
    refresh({ silent: false })
  },
)

// A new seen mark changes the new-comment counts. The first value only arrives with the connection.
watch(
  () => live.seenAt,
  (at, old) => old !== null && refresh(),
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
      if (countChanged && isSeen(s.time) && it.descendants > s.descendants) s.newComments = (s.newComments ?? 0) + it.descendants - s.descendants
      if (it.descendants != null) s.descendants = it.descendants
      if (it.title) s.title = it.title
    } else if (scoreChanged || countChanged) changed = true
  }
  if (changed) waiting.value = true
  // Points and comments decide the order of these sorts, so a change can move rows.
  const orderChanged = b.items.some((it) => byId.has(it.id) && (it.score != null || it.descendants != null))
  if ((current.value === 'points' || current.value === 'comments') && orderChanged && live.auto) schedule(2000)
  // Following is ordered by time, so a newly stored story can land anywhere in it: refetch.
  if (props.feed === 'follows' && b.items.some((it) => it.created && (it.type === 'story' || it.type === 'poll'))) {
    if (live.auto) schedule(1000)
    else waiting.value = true
  }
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
  <ListManager
    v-if="feed === 'follows'"
    :store="follows"
    placeholder="Follow a username or a site (example.com)"
    button="Follow"
    empty="Follow people and sites to see all their stories here, newest first."
  />
  <button v-if="waiting && !live.auto" class="changed" @click="load({ silent: true })">Updates available · click to refresh</button>

  <nav class="sortbar">
    Sort:
    <RouterLink v-for="k in sortsFor(feed)" :key="k" :to="sortLink(k)" :class="{ active: current === k }">{{ SORTS[k] }}</RouterLink>
    <label v-if="feed !== 'jobs'" class="minpoints" title="Hide stories with fewer points than this. Applies to every list.">
      Min points
      <input type="number" min="0" step="10" inputmode="numeric" placeholder="0" :value="live.minPoints || ''" @change="setMinPoints($event.target.value)" />
    </label>
  </nav>

  <p v-if="error && !hasStories" class="error">{{ error }}</p>
  <p v-else-if="loading" class="muted">Loading…</p>
  <p v-else-if="!hasStories && feed === 'follows'" class="muted">No stories from what you follow yet.</p>
  <p v-else-if="!hasStories" class="muted">Nothing here yet. The first sync is still loading this list.</p>

  <template v-else>
    <section v-for="pg in pages" :key="pg.page" class="page-block">
      <div class="page-gutter"><span class="page-label" :title="`Page ${pg.page}`">{{ pg.page }}</span></div>
      <TransitionGroup tag="ol" name="flip" class="stories">
        <li v-for="(s, i) in pg.stories" :key="s.id" class="story" :class="{ flash: flash[s.id], seen: isSeen(s.time), unseen: isUnseen(s.time) }">
          <span v-if="feed !== 'follows'" class="rank" :title="rankTitle(s)">{{ (pg.page - 1) * PAGE_SIZE + i + 1 }}.</span>
          <div class="body">
            <div class="title" :style="titleStyle(s)">
              <a v-if="s.url" :href="s.url" target="_blank" rel="noopener">{{ s.title }}</a>
              <RouterLink v-else :to="`/item/${s.id}`">{{ s.title }}</RouterLink>
              <span v-if="domain(s.url)" class="domain">({{ domain(s.url) }})</span>
            </div>
            <div class="meta">
              <template v-if="s.type !== 'job'">
                {{ s.score }} points
                <Sparkline v-if="live.sparklines" :data="sparks[s.id]?.score" :current="s.score" kind="points" />
                by
                <RouterLink :to="`/user/${s.by}`">{{ s.by }}</RouterLink>
              </template>
              {{ timeAgo(s.time) }}
              <span v-if="s.why" class="why">via {{ s.why.kind === 'user' ? 'following' : 'site' }} {{ s.why.value }}</span>
              <template v-if="s.type !== 'job'">
                | <RouterLink :to="`/item/${s.id}`">{{ s.descendants ? `${s.descendants} comments` : 'discuss' }}<span v-if="s.newComments" class="new-count"> ({{ s.newComments }} new)</span></RouterLink>
                <Sparkline v-if="live.sparklines && s.descendants" :data="sparks[s.id]?.comments" :current="s.descendants" kind="comments" />
                <span v-if="live.listKarma && s.descendants && karmas[s.id]" class="karma" :title="karmaTip(karmas[s.id])">
                  · {{ shortNumber(karmas[s.id].total) }}{{ karmas[s.id].known < karmas[s.id].commenters ? '+' : '' }} karma
                </span>
              </template>
            </div>
          </div>
        </li>
      </TransitionGroup>
    </section>

    <div ref="sentinel" class="sentinel">
      <span v-if="error" class="error">{{ error }} · <a href="#" @click.prevent="error = ''; loadMore()">retry</a></span>
      <span v-else-if="hasMore">{{ loadingMore ? 'Loading more…' : '' }}</span>
      <span v-else>End of list · {{ total.toLocaleString() }} stories</span>
    </div>
  </template>
</template>
