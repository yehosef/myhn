<script setup>
import { computed } from 'vue'
import { FEEDS, agoSeconds } from './api.js'
import { live, setAuto, setSizeByScore, setTrendColors } from './live.js'

// Header shows only the state; the details appear when hovering it.
const indicator = computed(() => {
  const s = live.status
  if (!live.connected) return { cls: 'bad', label: 'Disconnected from server' }
  if (!s) return { cls: 'syncing', label: 'Connecting…' }
  if (live.now - live.statusAt > 10_000) return { cls: 'bad', label: 'Server not responding' }
  if (s.state === 'live') return { cls: 'ok', label: 'Up to date' }
  if (s.state === 'syncing') return { cls: 'syncing', label: `Syncing · ${(s.backlog.high + s.backlog.normal).toLocaleString()} queued` }
  if (s.state === 'connecting') return { cls: 'syncing', label: 'Connecting to HN…' }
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
  lines.push(`HN streams: ${Object.values(s.streams).filter(Boolean).length} of ${Object.keys(s.streams).length} connected`)
  lines.push(`${s.clients} browser${s.clients === 1 ? '' : 's'} connected`)
  return lines
})
</script>

<template>
  <header class="topbar">
    <RouterLink to="/top" class="logo">HN</RouterLink>
    <nav>
      <RouterLink v-for="(f, key) in FEEDS" :key="key" :to="`/${key}`">{{ f.title }}</RouterLink>
      <RouterLink to="/muted" class="quiet" title="Users and sites hidden from the lists">Muted</RouterLink>
    </nav>
    <div class="right">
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
      <div class="live" :class="indicator.cls" tabindex="0">
        <span class="dot"></span>
        <span class="label">{{ indicator.label }}</span>
        <div v-if="details.length" class="pop">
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
