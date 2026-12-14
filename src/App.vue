<script setup>
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { FEEDS, SORTS, SHOWS, SHOW_TIPS, defaultSort, sortsFor, sortLink, agoSeconds, timeAgo } from './api.js'
import HeaderMenu from './components/HeaderMenu.vue'
import { jump } from './jump.js'
import { live, setAuto, setSizeByScore, setTrendColors, setSparklines, setListKarma, setNameKarma, setTags, setSeen, setShow } from './live.js'
import { setTagging } from './api.js'

// Once a list is scrolled, its Sort and Show rows are gone from view: the header takes them over, and
// the list links, Sort and Show each shrink to the current choice.
const SCROLLED_AT = 32 // the row under the header is out of sight
const route = useRoute()
const feed = computed(() => (FEEDS[route.path.slice(1)] ? route.path.slice(1) : null))
const sort = computed(() => (route.query.sort in SORTS ? route.query.sort : feed.value && defaultSort(feed.value)))
const tag = computed(() => (typeof route.query.tag === 'string' ? route.query.tag : ''))
const scrolled = ref(false)
const onScroll = () => (scrolled.value = window.scrollY > SCROLLED_AT)
const compact = computed(() => scrolled.value && !!feed.value)
const tabs = Object.keys(FEEDS).filter((k) => k !== 'follows')
const showLabel = (key) => (key === 'all' ? 'All stories' : SHOWS[key])
onMounted(() => {
  window.addEventListener('scroll', onScroll, { passive: true })
  onScroll()
})
onUnmounted(() => window.removeEventListener('scroll', onScroll))

// Header shows only a colored circle; the state and details appear when hovering it.
const indicator = computed(() => {
  const s = live.status
  if (!live.connected) return { cls: 'bad', label: 'Disconnected from server' }
  if (!s) return { cls: 'bad', label: 'Connecting…' }
  if (live.now - live.statusAt > 10_000) return { cls: 'bad', label: 'Server not responding' }
  if (s.state === 'live') return { cls: 'ok', label: 'Up to date' }
  if (s.state === 'syncing') return { cls: 'ok', label: `Syncing · ${(s.backlog.high + s.backlog.normal).toLocaleString()} queued` }
  if (s.state === 'connecting') return { cls: 'bad', label: 'Connecting to HN…' }
  return { cls: 'bad', label: 'HN stream down, reconnecting…' }
})

const details = computed(() => {
  const s = live.status
  if (!s) return []
  const lines = []
  if (s.lastChangeAt) lines.push(`Last change ${agoSeconds(Math.max(0, Math.floor((live.now - s.lastChangeAt) / 1000)))}`)
  lines.push(`${s.items.toLocaleString()} items stored`)
  lines.push(`Newest id ${s.localMax} (HN: ${s.remoteMax})`)
  if (s.backlog.crawl > 0) lines.push(`Indexing comments: ${s.backlog.crawl.toLocaleString()} queued`)
  const f = s.fill
  if (f && !f.done) lines.push(`Filling in old replies: ${f.stored.toLocaleString()} stored this run, about ${(f.missing ?? 0).toLocaleString()} still missing (sweep ${f.sweep})`)
  const t = s.tagging
  if (t?.on) {
    lines.push(`Tags: ${t.tagged} of ${t.listed} stories in Top tagged · $${t.spent24h.toFixed(3)} in 24 hours, $${t.spentTotal.toFixed(3)} in all`)
    if (t.error) lines.push(`Tagging: ${t.error}`)
  } else if (t) lines.push('Tagging is off')
  lines.push(`HN streams: ${Object.values(s.streams).filter(Boolean).length} of ${Object.keys(s.streams).length} connected`)
  lines.push(`${s.clients} browser${s.clients === 1 ? '' : 's'} connected`)
  return lines
})

// Ring around the circle: fills over the time HN usually takes between two updates. It is a CSS
// animation restarted on each update, started part way in when the page opens between two of them.
const ring = ref(null)
watch(
  () => live.status?.lastUpdateAt,
  (at) => {
    const s = live.status
    ring.value = at ? { key: at, duration: s.updateInterval / 1000, delay: -(s.now - at) / 1000 } : null
  },
  { immediate: true },
)

// Gear menu with the display switches.
const menu = ref(false)
const menuEl = ref(null)
const closeOutside = (e) => !menuEl.value?.contains(e.target) && (menu.value = false)
const closeEscape = (e) => e.key === 'Escape' && (menu.value = false)
onMounted(() => {
  document.addEventListener('pointerdown', closeOutside)
  document.addEventListener('keydown', closeEscape)
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', closeOutside)
  document.removeEventListener('keydown', closeEscape)
})

// "Mark all as seen", with a short chance to take it back.
const undo = ref(null) // the mark that was replaced
const seenError = ref('')
let undoTimer = null
async function markSeen(at) {
  seenError.value = ''
  clearTimeout(undoTimer)
  try {
    const r = await setSeen(at)
    undo.value = at == null ? r.prev : null
    undoTimer = setTimeout(() => (undo.value = null), 10_000)
  } catch (e) {
    seenError.value = e.message
  }
}
const seenTip = computed(() =>
  live.seenAt ? `Marked ${timeAgo(live.seenAt)}. Stories that were in a list then, and comments posted before it, are dimmed.` : 'Dim what is in the lists and every comment posted up to now',
)
</script>

<template>
  <header class="topbar" :class="{ compact }">
    <RouterLink to="/top" class="logo">HN</RouterLink>
    <nav>
      <HeaderMenu v-if="compact" name="List" :label="tabs.includes(feed) ? FEEDS[feed].title : 'Lists'" :on="tabs.includes(feed)">
        <RouterLink v-for="key in tabs" :key="key" :to="`/${key}`" :class="{ chosen: feed === key }">{{ FEEDS[key].title }}</RouterLink>
      </HeaderMenu>
      <template v-else>
        <RouterLink v-for="key in tabs" :key="key" :to="`/${key}`">{{ FEEDS[key].title }}</RouterLink>
      </template>
      <RouterLink to="/follows">{{ FEEDS.follows.title }}</RouterLink>
      <RouterLink to="/muted" class="quiet" title="Users and sites hidden from the lists">Muted</RouterLink>
      <HeaderMenu v-if="compact" name="Sort" :label="SORTS[sort]">
        <RouterLink v-for="k in sortsFor(feed)" :key="k" :to="sortLink(feed, k, tag)" :class="{ chosen: sort === k }">{{ SORTS[k] }}</RouterLink>
      </HeaderMenu>
      <HeaderMenu v-if="compact && live.seenAt" class="show-narrow" name="Show" :label="showLabel(live.show)">
        <button v-for="(label, key) in SHOWS" :key="key" :class="{ chosen: live.show === key }" :title="SHOW_TIPS[key]" @click="setShow(key)">{{ label }}</button>
      </HeaderMenu>
    </nav>
    <div class="seen-actions">
      <button class="arrow" :disabled="!live.seenAt" title="Previous new item on this page" aria-label="Previous new item" @click="jump(-1)">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" /></svg>
      </button>
      <button class="arrow" :disabled="!live.seenAt" title="Next new item on this page" aria-label="Next new item" @click="jump(1)">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3v10M3.5 8.5 8 13l4.5-4.5" /></svg>
      </button>
      <button class="mark-seen" :title="seenTip" @click="markSeen()">Mark all as seen</button>
      <button v-if="undo !== null" class="undo" @click="markSeen(undo)">Undo</button>
      <span v-if="seenError" class="seen-error" :title="seenError">Failed</span>
    </div>
    <HeaderMenu v-if="compact && live.seenAt" class="show-wide" name="Show" :label="showLabel(live.show)">
      <button v-for="(label, key) in SHOWS" :key="key" :class="{ chosen: live.show === key }" :title="SHOW_TIPS[key]" @click="setShow(key)">{{ label }}</button>
    </HeaderMenu>
    <div class="right">
      <div ref="menuEl" class="settings">
        <button class="gear" :aria-expanded="menu" aria-label="Display settings" title="Display settings" @click="menu = !menu">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path fill="currentColor" d="M19.4 13a7.8 7.8 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3.2h-4l-.4 2.7a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.8 7.8 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.6 7.6 0 0 0 1.7 1l.4 2.7h4l.4-2.7a7.6 7.6 0 0 0 1.7-1l2.5 1 2-3.5ZM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" />
          </svg>
        </button>
        <div v-show="menu" class="menu">
          <label class="switch" title="On: scores change in place and stories move to their new rank as it happens. Off: the page stays put and offers a refresh.">
            <input type="checkbox" :checked="live.auto" @change="setAuto($event.target.checked)" />
            <span class="track"></span>
            <span class="switch-label">Live updates</span>
          </label>
          <label class="switch" title="Headline size grows with the score on a log scale: 10 points or fewer is normal size, 500 points or more is the largest.">
            <input type="checkbox" :checked="live.sizeByScore" @change="setSizeByScore($event.target.checked)" />
            <span class="track"></span>
            <span class="switch-label">Size by points</span>
          </label>
          <label class="switch" title="Headline color shows momentum: red when a story is climbing its list, blue when it is sliding, black when steady, compared with about 45 minutes ago. Not used on New and Jobs.">
            <input type="checkbox" :checked="live.trendColors" @change="setTrendColors($event.target.checked)" />
            <span class="track"></span>
            <span class="switch-label">Trend colors</span>
          </label>
          <label class="switch" title="Tiny lines next to points and comments: growth from posting until now.">
            <input type="checkbox" :checked="live.sparklines" @change="setSparklines($event.target.checked)" />
            <span class="track"></span>
            <span class="switch-label">Sparklines</span>
          </label>
          <label class="switch" title="Next to the comment count: the combined karma of everyone who commented, each counted once.">
            <input type="checkbox" :checked="live.listKarma" @change="setListKarma($event.target.checked)" />
            <span class="track"></span>
            <span class="switch-label">Comment karma</span>
          </label>
          <label class="switch" title="Each member's karma in brackets after their name. Hover a name for more.">
            <input type="checkbox" :checked="live.nameKarma" @change="setNameKarma($event.target.checked)" />
            <span class="track"></span>
            <span class="switch-label">Karma by names</span>
          </label>
          <label class="switch" title="Topic tags under story titles">
            <input type="checkbox" :checked="live.tags" @change="setTags($event.target.checked)" />
            <span class="track"></span>
            <span class="switch-label">Topic tags</span>
          </label>
          <label class="switch" title="Every ten minutes, stories in Top without tags are tagged by Claude Haiku. Uses a little of your Claude account's usage; progress and cost are in the status circle and at /api/tagging.">
            <input type="checkbox" :checked="live.status?.tagging?.on" @change="setTagging($event.target.checked)" />
            <span class="track"></span>
            <span class="switch-label">Tag new stories (uses Claude)</span>
          </label>
        </div>
      </div>
      <div class="live" :class="indicator.cls" tabindex="0" role="status" :aria-label="indicator.label">
        <svg class="status-dot" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
          <circle class="ring-bg" cx="10" cy="10" r="8" />
          <circle
            v-if="ring && indicator.cls === 'ok'"
            :key="ring.key"
            class="ring-fill"
            cx="10"
            cy="10"
            r="8"
            pathLength="100"
            :style="{ animationDuration: `${ring.duration}s`, animationDelay: `${ring.delay}s` }"
          />
          <circle class="core" cx="10" cy="10" r="5.5" />
        </svg>
        <div class="pop">
          <div>{{ indicator.label }}</div>
          <div v-for="l in details" :key="l">{{ l }}</div>
        </div>
      </div>
    </div>
  </header>
  <main>
    <RouterView v-slot="{ Component, route }">
      <!-- Lists stay alive behind a story page, so Back returns to the same place in an endless scroll. -->
      <KeepAlive include="StoryList" :max="8">
        <component :is="Component" :key="route.fullPath" />
      </KeepAlive>
    </RouterView>
  </main>
</template>
