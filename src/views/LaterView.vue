<script setup>
// Read later in two panes: the list on the left, the chosen story (summary and comments) on the right.
// On a narrow window it is the ordinary list, and a story opens as a page of its own.
import { computed, ref, watch, onMounted, onUnmounted, onActivated } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { SORTS } from '../api.js'
import { saved, remove, markRead } from '../saved.js'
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
    <div ref="listPane" class="pane-list" @scroll="listTop = $event.target.scrollTop">
      <StoryList ref="list" :key="sort + tag" feed="later" :sort="sort" :tag="tag" pane :selected="selected" @select="select" />
    </div>
    <div ref="reader" class="pane-read">
      <template v-if="selected">
        <div v-if="saved.later.has(selected)" class="pane-bar">
          <button class="pane-done" title="Take it off Read later and go to the next story" @click="remove([selected], 'later')">✓ Done</button>
        </div>
        <ItemView :key="selected" :id="String(selected)" />
      </template>
      <p v-else class="pane-empty muted">Pick a story on the left to read its summary and comments here.</p>
    </div>
  </div>
</template>
