<script setup>
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { FEEDS, agoSeconds, timeAgo } from './api.js'
import HeaderMenu from './components/HeaderMenu.vue'
import Keys from './components/Keys.vue'
import { saved } from './saved.js'
import { closePanel } from './mine.js'
import { seenUi, markSeen } from './seen.js'
import { live, setAuto, setSizeByScore, setTrendColors, setSparklines, setListKarma, setNameKarma, setTags } from './live.js'
import { setTagging } from './api.js'

// One line at every width: when room runs out, the HN lists fold into a menu (style.css) and the reader's
// own two lists, Read later and Saved, stay.
const route = useRoute()
// A tag panel belongs to the page it was opened on, and Read later's reading pane moving to another story.
watch(() => route.fullPath, () => closePanel())
const feed = computed(() => (FEEDS[route.path.slice(1)] ? route.path.slice(1) : null))
const hnLists = Object.keys(FEEDS).filter((key) => !FEEDS[key].own)
const inHnList = computed(() => !!feed.value && !FEEDS[feed.value].own)
// What sticks under the header needs to know how tall it is.
const topbar = ref(null)
let sizes = null
onMounted(() => {
  sizes = new ResizeObserver(() => document.documentElement.style.setProperty('--topbar', `${topbar.value.offsetHeight}px`))
  sizes.observe(topbar.value)
})
onUnmounted(() => sizes?.disconnect())

const unread = computed(() => live.replies?.unread ?? 0)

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

const seenTip = computed(() =>
  live.seenAt ? `Marked ${timeAgo(live.seenAt)}. Stories that were in a list then, and comments posted before it, are dimmed.` : 'Dim what is in the lists and every comment posted up to now',
)
</script>

<template>
  <header ref="topbar" class="topbar">
    <RouterLink to="/top" class="logo">HN</RouterLink>
    <nav>
      <div class="hn-lists">
        <RouterLink v-for="key in hnLists" :key="key" :to="`/${key}`">{{ FEEDS[key].title }}</RouterLink>
      </div>
      <HeaderMenu class="hn-menu" name="List" :label="inHnList ? FEEDS[feed].title : 'Lists'" :on="inHnList">
        <RouterLink v-for="key in hnLists" :key="key" :to="`/${key}`" :class="{ chosen: feed === key }">{{ FEEDS[key].title }}</RouterLink>
      </HeaderMenu>
      <div class="own-lists">
        <RouterLink to="/later" title="Read later">
          <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" /></svg>
          <span class="later-word">Read later</span><template v-if="saved.later.size"> ({{ saved.later.size }})</template>
        </RouterLink>
        <RouterLink to="/saved" title="Saved" aria-label="Saved">
          <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M4 2.5h8v11L8 10.8l-4 2.7Z" /></svg>
          <span class="saved-word">Saved</span>
        </RouterLink>
        <RouterLink to="/replies" class="replies-link" title="Replies to you" :aria-label="unread ? `Replies to you, ${unread} new` : 'Replies to you'">
          <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M2.5 3h11v7.5H7L4 13v-2.5H2.5Z" /></svg>
          <span class="saved-word">Replies</span>
          <span v-if="unread" class="badge">{{ unread > 99 ? '99+' : unread }}</span>
        </RouterLink>
      </div>
    </nav>
    <!-- Against the right edge, so it stays put when Sort and Show arrive on the left. -->
    <div class="right">
      <div class="seen-actions">
        <span v-if="seenUi.error" class="seen-error" :title="seenUi.error">Failed</span>
        <button v-if="seenUi.undo !== null" class="undo" @click="markSeen(seenUi.undo)">Undo</button>
        <button class="seen-btn" :title="seenTip" @click="markSeen()"><span class="mark-word">Mark </span><span class="seen-word">seen</span></button>
      </div>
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
          <label class="switch" title="Under each story: the karma of the person behind each comment, averaged over the comments.">
            <input type="checkbox" :checked="live.listKarma" @change="setListKarma($event.target.checked)" />
            <span class="track"></span>
            <span class="switch-label">Discussion karma</span>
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
          <label class="switch" title="Every ten minutes, stories in Top without tags are tagged by Claude Haiku, and anything you save within seconds. Uses a little of your Claude account's usage; progress and cost are in the status circle and at /api/tagging.">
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
  <main :class="{ 'two-pane': feed === 'later' }">
    <RouterView v-slot="{ Component, route }">
      <!-- Lists stay alive behind a story page, so Back returns to the same place in an endless scroll.
           Read later keeps its selected story in the query, and Saved its search, so each is one view whatever the query says. -->
      <KeepAlive include="StoryList,LaterView,SavedView" :max="8">
        <component :is="Component" :key="route.path === '/later' || route.path === '/saved' ? route.path : route.fullPath" />
      </KeepAlive>
    </RouterView>
  </main>
  <Keys />
</template>
