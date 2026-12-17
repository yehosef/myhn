<script setup>
// Read later in two panes: the list on the left, the chosen story (summary and comments) on the right.
// On a narrow window it is the ordinary list, and a story opens as a page of its own.
import { computed, ref, watch, onMounted, onUnmounted, onActivated } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { SORTS } from '../api.js'
import { saved, markRead } from '../saved.js'
import StoryList from './StoryList.vue'
import ItemView from './ItemView.vue'

const route = useRoute()
const router = useRouter()
const sort = computed(() => (route.query.sort in SORTS ? route.query.sort : ''))
const tag = computed(() => (typeof route.query.tag === 'string' ? route.query.tag : ''))
const selected = computed(() => (/^\d+$/.test(route.query.id ?? '') ? Number(route.query.id) : null))

const media = window.matchMedia('(min-width: 900px)')
const wide = ref(media.matches)
const onMedia = (e) => (wide.value = e.matches)
onMounted(() => media.addEventListener('change', onMedia))
onUnmounted(() => media.removeEventListener('change', onMedia))

// replace: Back leaves Read later in one step, however many stories were looked at.
const select = (id) => {
  const { id: _, ...rest } = route.query
  router.replace({ query: id ? { ...rest, id } : rest })
  if (id) markRead(id)
}

// The line between the panes drags. A width chosen this way is remembered; double-click goes back to the default.
const WIDTH_KEY = 'later-list-width'
const width = ref(Number(localStorage.getItem(WIDTH_KEY)) || null)
const listStyle = computed(() => (width.value ? { width: `clamp(240px, ${width.value}px, calc(100% - 360px))` } : null))
const dragging = ref(false)
let grab = 0
function setWidth(px) {
  const room = listPane.value.parentElement.clientWidth - 360
  width.value = Math.round(Math.min(Math.max(px, 240), room))
}
function keepWidth() {
  if (width.value) localStorage.setItem(WIDTH_KEY, String(width.value))
  else localStorage.removeItem(WIDTH_KEY)
}
function startDrag(e) {
  if (e.button !== 0) return
  e.preventDefault()
  e.currentTarget.setPointerCapture(e.pointerId)
  grab = e.clientX - listPane.value.getBoundingClientRect().width
  dragging.value = true
}
function drag(e) {
  if (dragging.value) setWidth(e.clientX - grab)
}
function endDrag() {
  if (!dragging.value) return
  dragging.value = false
  keepWidth()
}
function nudge(by) {
  setWidth(listPane.value.getBoundingClientRect().width + by)
  keepWidth()
}
function resetWidth() {
  width.value = null
  keepWidth()
}

const list = ref(null)
// The view is kept alive behind other pages, but a pane loses its scroll position while detached.
const listPane = ref(null)
let listTop = 0
onActivated(() => listPane.value && (listPane.value.scrollTop = listTop))
const reader = ref(null)
watch(selected, () => reader.value?.scrollTo(0, 0))

// When the story being read leaves the list (Done, here or on its row), move on to the next one.
let order = []
watch(
  () => list.value?.ids,
  (ids) => {
    if (ids?.length && (!selected.value || ids.includes(selected.value))) order = [...ids]
  },
  { deep: true },
)
watch(
  () => selected.value && saved.later.has(selected.value),
  (on, was) => {
    if (on || !was || saved.removed?.kind !== 'later' || !saved.removed.ids.includes(selected.value)) return
    const left = (id) => saved.later.has(id)
    const at = order.indexOf(selected.value)
    select(order.slice(at + 1).find(left) ?? order.slice(0, Math.max(0, at)).reverse().find(left) ?? null)
  },
)
</script>

<template>
  <StoryList v-if="!wide" :key="sort + tag" feed="later" :sort="sort" :tag="tag" />
  <div v-else class="panes">
    <div ref="listPane" class="pane-list" :style="listStyle" @scroll="listTop = $event.target.scrollTop">
      <StoryList ref="list" :key="sort + tag" feed="later" :sort="sort" :tag="tag" pane :selected="selected" @select="select" />
    </div>
    <div
      class="pane-split"
      :class="{ dragging }"
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the story list"
      tabindex="0"
      title="Drag to resize · double-click to reset"
      @pointerdown="startDrag"
      @pointermove="drag"
      @pointerup="endDrag"
      @lostpointercapture="endDrag"
      @dblclick="resetWidth"
      @keydown.left.prevent="nudge(-20)"
      @keydown.right.prevent="nudge(20)"
    ></div>
    <div ref="reader" class="pane-read">
      <template v-if="selected">
        <ItemView :key="selected" :id="String(selected)" />
      </template>
      <p v-else class="pane-empty muted">Pick a story on the left to read its summary and comments here.</p>
    </div>
  </div>
</template>
