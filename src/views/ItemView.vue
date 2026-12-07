<script setup>
import { ref, computed, provide, onUnmounted, watch } from 'vue'
import { fetchItem, domain, timeAgo } from '../api.js'
import { live, onBatch, setOnlyNew } from '../live.js'
import CommentList from '../components/CommentList.vue'
import { countNew } from '../tree.js'
import HistoryChart from '../components/HistoryChart.vue'
import ListToggle from '../components/ListToggle.vue'
import { follows, mutes } from '../follows.js'
import Summary from '../components/Summary.vue'

const props = defineProps({ id: String })
const item = ref(null)
const error = ref('')
const refresh = ref(0)
const waiting = ref(false) // new activity exists that is not shown yet (switch off)
const fresh = ref(new Set()) // comments that arrived with the last refresh, highlighted briefly
provide('freshIds', fresh)

const idsOf = (node, set = new Set()) => {
  for (const c of node.children) {
    set.add(c.id)
    idsOf(c, set)
  }
  return set
}

// Comments posted since the seen mark. A story newer than the mark is new as a whole.
const older = computed(() => !!item.value && !!live.seenAt && item.value.time <= live.seenAt)
const newCount = computed(() => (older.value ? countNew(item.value) : 0))
provide('onlyNew', computed(() => live.onlyNew && older.value))

let known = null
async function load({ highlight = false } = {}) {
  try {
    const tree = await fetchItem(Number(props.id))
    const ids = idsOf(tree)
    if (known && highlight) {
      const added = [...ids].filter((i) => !known.has(i))
      if (added.length) {
        fresh.value = new Set(added)
        setTimeout(() => (fresh.value = new Set()), 4500)
      }
    }
    known = ids
    item.value = tree
    waiting.value = false
    refresh.value++
  } catch (e) {
    error.value = e.message
  }
}
load()
watch(() => live.epoch, () => load())
watch(
  () => live.auto,
  (on) => {
    if (on && waiting.value) load({ highlight: true })
  },
)

// New comments and score changes arrive as batches naming the story they belong to.
let timer = null
const off = onBatch((b) => {
  if (!b.roots.includes(Number(props.id))) return
  if (!live.auto) {
    waiting.value = true
    return
  }
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    load({ highlight: true })
  }, 1000)
})
onUnmounted(() => {
  off()
  clearTimeout(timer)
})
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="!item" class="muted">Loading…</p>
  <article v-else class="item">
    <button v-if="waiting && !live.auto" class="changed" @click="load({ highlight: true })">New activity · click to refresh</button>
    <h1>
      <a v-if="item.url" :href="item.url" target="_blank" rel="noopener">{{ item.title }}</a>
      <span v-else>{{ item.title }}</span>
      <span v-if="domain(item.url)" class="domain">({{ domain(item.url) }})</span>
      <ListToggle v-if="domain(item.url)" :store="follows" kind="domain" :value="domain(item.url)" off="Follow" on="Following" tip="Show stories in Following from" />
      <ListToggle v-if="domain(item.url)" :store="mutes" kind="domain" :value="domain(item.url)" off="Mute" on="Muted" tip="Hide stories from" />
    </h1>
    <div class="meta">
      <template v-if="item.score != null">{{ item.score }} points by </template>
      <RouterLink v-if="item.by" :to="`/user/${item.by}`">{{ item.by }}</RouterLink>
      <ListToggle v-if="item.by" :store="follows" kind="user" :value="item.by" off="Follow" on="Following" tip="Show stories in Following from" />
      <ListToggle v-if="item.by" :store="mutes" kind="user" :value="item.by" off="Mute" on="Muted" tip="Hide stories from" />
      {{ timeAgo(item.time) }}
      <template v-if="item.descendants != null">| {{ item.descendants }} comments<span v-if="newCount" class="new-count"> ({{ newCount }} new)</span></template>
    </div>
    <Summary v-if="item.url" :id="item.id" />
    <div v-if="item.text" class="text" v-html="item.text"></div>

    <HistoryChart v-if="item.type === 'story' || item.type === 'poll'" :id="item.id" :refresh="refresh" />

    <div v-if="older && item.children.length" class="comment-tools">
      <label class="switch" title="Fold away older threads and shorten the older comments that lead to a new one">
        <input type="checkbox" :checked="live.onlyNew" @change="setOnlyNew($event.target.checked)" />
        <span class="track"></span>
        <span class="switch-label">Only new comments</span>
      </label>
      <span class="muted">{{ newCount ? `${newCount} new since you marked` : 'Nothing new since you marked' }}</span>
    </div>
    <CommentList :nodes="item.children" :parent="item" />
    <p v-if="!item.children.length" class="muted">No comments yet.</p>
  </article>
</template>
