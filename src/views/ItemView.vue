<script setup>
import { ref, computed, provide, onUnmounted, watch } from 'vue'
import { fetchItem, fetchKarma, recordOpen, domain, timeAgo } from '../api.js'
import { live, onBatch, setOnlyNew } from '../live.js'
import CommentList from '../components/CommentList.vue'
import { countNew } from '../tree.js'
import { markCovers } from '../marks.js'
import HistoryChart from '../components/HistoryChart.vue'
import ListToggle from '../components/ListToggle.vue'
import { follows, mutes } from '../follows.js'
import Summary from '../components/Summary.vue'
import UserName from '../components/UserName.vue'
import { useRouter } from 'vue-router'
import { plural, setTitle, textLink } from '../text.js'

const props = defineProps({ id: String })
const router = useRouter()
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

// Comments are new after the later of the seen mark and the visit before this one. A story posted after
// that moment is new as a whole.
const lastVisit = ref(0)
recordOpen(Number(props.id))
  .then((r) => (lastVisit.value = r.prev))
  .catch(() => {})
const mark = computed(() => (markCovers(Number(props.id), live.seenAt) ? (live.seenAt ?? 0) : 0))
const since = computed(() => Math.max(mark.value, lastVisit.value))
provide('since', since)
const older = computed(() => !!item.value && since.value > 0 && item.value.time <= since.value)
const newCount = computed(() => (older.value ? countNew(item.value, since.value) : 0))
const sinceWhat = computed(() => (lastVisit.value > mark.value ? 'your last visit' : 'you marked'))
provide('onlyNew', computed(() => live.onlyNew && older.value))

// Combined karma of the commenters. Asked for after the comments are in, since it counts stored ones.
const karma = ref(null)
let karmaBusy = false
let karmaTimer = null
let karmaTries = 0
async function loadKarma() {
  if (karmaBusy) return
  karmaBusy = true
  try {
    karma.value = await fetchKarma(Number(props.id))
    // A big thread seen for the first time takes more than one round.
    clearTimeout(karmaTimer)
    if (karma.value.known < karma.value.commenters && karmaTries++ < 10) karmaTimer = setTimeout(loadKarma, 1000)
  } catch {
    // Leave the last value; the next refresh asks again.
  } finally {
    karmaBusy = false
  }
}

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
    setTitle(tree.title ?? `Comment by ${tree.by ?? 'unknown'}`)
    loadKarma()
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
  clearTimeout(karmaTimer)
})
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="!item" class="muted">Loading…</p>
  <article v-else class="item">
    <button v-if="waiting && !live.auto" class="changed" @click="load({ highlight: true })">New activity · click to refresh</button>
    <h1>
      <a v-if="item.url" :href="item.url" target="_blank" rel="noopener">{{ item.title }}</a>
      <span v-else>{{ item.title ?? (item.type === 'comment' ? 'Comment' : '') }}</span>
      <span v-if="domain(item.url)" class="domain">({{ domain(item.url) }})</span>
      <ListToggle v-if="domain(item.url)" :store="follows" kind="domain" :value="domain(item.url)" off="Follow" on="Following" tip="Show stories in Following from" />
      <ListToggle v-if="domain(item.url)" :store="mutes" kind="domain" :value="domain(item.url)" off="Mute" on="Muted" tip="Hide stories from" />
    </h1>
    <div v-if="live.tags && item.tags?.length" class="tags" :title="item.tagNames?.length ? `About: ${item.tagNames.join(', ')}` : ''">
      <RouterLink v-for="t in item.tags" :key="t" :to="{ path: '/top', query: { tag: t } }" class="tag" :class="{ unsure: item.tagsUnsure }" :title="`Stories about ${t} in Top`">{{ t }}</RouterLink>
    </div>
    <div class="meta">
      <template v-if="item.score != null">{{ plural(item.score, 'point') }} by </template>
      <UserName v-if="item.by" :name="item.by" />
      <ListToggle v-if="item.by" :store="follows" kind="user" :value="item.by" off="Follow" on="Following" tip="Show stories in Following from" />
      <ListToggle v-if="item.by" :store="mutes" kind="user" :value="item.by" off="Mute" on="Muted" tip="Hide stories from" />
      {{ timeAgo(item.time) }}
      <template v-if="item.descendants != null">| {{ plural(item.descendants, 'comment') }}<span v-if="newCount" class="new-count"> ({{ newCount }} new)</span></template>
      <span v-if="karma?.commenters" :title="`Combined karma of the ${karma.commenters} people who commented, each counted once${karma.known < karma.commenters ? ` (${karma.known} looked up so far)` : ''}`">
        | comment karma {{ karma.total.toLocaleString() }}{{ karma.known < karma.commenters ? '+' : '' }}
        <span class="muted">({{ plural(karma.commenters, 'person', 'people') }})</span>
      </span>
      | <a :href="`https://news.ycombinator.com/item?id=${item.id}`" target="_blank" rel="noopener">on HN</a>
      <template v-if="item.parent">| <RouterLink :to="`/item/${item.parent}`">parent</RouterLink></template>
    </div>
    <Summary v-if="item.url" :id="item.id" />
    <div v-if="item.text" class="text" @click="textLink($event, router)" v-html="item.text"></div>

    <HistoryChart v-if="item.type === 'story' || item.type === 'poll'" :id="item.id" :refresh="refresh" />

    <div v-if="older && item.children.length" class="comment-tools">
      <label class="switch" title="Fold away older threads and shorten the older comments that lead to a new one">
        <input type="checkbox" :checked="live.onlyNew" @change="setOnlyNew($event.target.checked)" />
        <span class="track"></span>
        <span class="switch-label">Only new comments</span>
      </label>
      <span class="muted">{{ newCount ? `${newCount} new since ${sinceWhat}` : `Nothing new since ${sinceWhat}` }}</span>
    </div>
    <CommentList :nodes="item.children" :parent="item" />
    <p v-if="!item.children.length" class="muted">No comments yet.</p>
  </article>
</template>
