<script setup>
// Saved as a library: a column with search and every tag in use (the reader's own tags, then the automatic
// topics, each with its count), and the list. Search, tag and sort live in the query, so a view can be
// bookmarked. The column's counts cover what the search matches, before the tag filter.
import { computed, ref, watch, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { SORTS } from '../api.js'
import StoryList from './StoryList.vue'

const route = useRoute()
const router = useRouter()
// This view stays alive behind other pages: only the query of /saved itself counts.
const query = ref({ ...route.query })
watch(
  () => route.fullPath,
  () => route.path === '/saved' && (query.value = { ...route.query }),
)
const str = (v) => (typeof v === 'string' ? v : '')
const sort = computed(() => (query.value.sort in SORTS ? query.value.sort : ''))
const tag = computed(() => str(query.value.tag))
const q = computed(() => str(query.value.q).trim())

// Typing searches after a short pause; the address follows without adding history entries.
const typed = ref(q.value)
watch(q, (v) => v !== typed.value.trim() && (typed.value = v))
let timer = null
watch(typed, (v) => {
  clearTimeout(timer)
  timer = setTimeout(() => {
    const w = v.trim()
    if (w === q.value) return
    const { q: _, ...rest } = query.value
    router.replace({ path: '/saved', query: w ? { ...rest, q: w } : rest })
  }, 250)
})
onUnmounted(() => clearTimeout(timer))

const facets = ref({ mine: [], topics: [], uncategorized: 0 })
const UNCATEGORIZED = '-' // no real tag can be a lone hyphen
const TOPICS_SHOWN = 15
const allTopics = ref(false)
const topics = computed(() => (allTopics.value ? facets.value.topics : facets.value.topics.slice(0, TOPICS_SHOWN)))
// A second click on the chosen tag clears it.
function tagTo(t) {
  const { tag: _, ...rest } = query.value
  return { path: '/saved', query: t === tag.value ? rest : { ...rest, tag: t } }
}
const listKey = computed(() => `${sort.value}|${tag.value}|${q.value}`)
</script>

<template>
  <div class="library">
    <aside class="lib-side" aria-label="Search and tags">
      <input v-model="typed" class="lib-search" type="search" placeholder="Search saved" aria-label="Search saved" />
      <ul v-if="facets.uncategorized || tag === UNCATEGORIZED" class="lib-tags lib-uncat">
        <li>
          <RouterLink :to="tagTo(UNCATEGORIZED)" class="tag" :class="{ on: tag === UNCATEGORIZED }" title="Saved, with none of your tags yet">Uncategorized</RouterLink><span class="n">{{ facets.uncategorized }}</span>
        </li>
      </ul>
      <template v-if="facets.mine.length">
        <h3>Your tags</h3>
        <ul class="lib-tags">
          <li v-for="f in facets.mine" :key="f.tag">
            <RouterLink :to="tagTo(f.tag)" class="tag mine" :class="{ on: f.tag === tag }">{{ f.tag }}</RouterLink><span class="n">{{ f.n }}</span>
          </li>
        </ul>
      </template>
      <template v-if="facets.topics.length">
        <h3>Topics</h3>
        <ul class="lib-tags">
          <li v-for="f in topics" :key="f.tag">
            <RouterLink :to="tagTo(f.tag)" class="tag" :class="{ on: f.tag === tag }">{{ f.tag }}</RouterLink><span class="n">{{ f.n }}</span>
          </li>
        </ul>
        <button v-if="facets.topics.length > TOPICS_SHOWN" class="link more-topics" @click="allTopics = !allTopics">
          {{ allTopics ? 'Fewer topics' : `All ${facets.topics.length} topics` }}
        </button>
      </template>
      <p v-if="!facets.mine.length" class="muted lib-hint">To organize, press the tag button beside a saved item.</p>
    </aside>
    <div class="lib-list">
      <StoryList :key="listKey" feed="saved" :sort="sort" :tag="tag" :q="q" @facets="facets = $event" />
    </div>
  </div>
</template>
