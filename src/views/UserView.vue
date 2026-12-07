<script setup>
import { ref, computed, watch } from 'vue'
import { fetchUser, timeAgo, SORTS } from '../api.js'
import ListToggle from '../components/ListToggle.vue'
import { follows, mutes } from '../follows.js'
import { live } from '../live.js'
import { noteMarks } from '../marks.js'
import { useRouter } from 'vue-router'
import { plural, setTitle, textLink } from '../text.js'

const props = defineProps({ id: String })
const router = useRouter()
setTitle(props.id)
const user = ref(null)
const error = ref('')
const sort = ref('new')
const ORDER = { points: (a, b) => (b.score ?? -1) - (a.score ?? -1), comments: (a, b) => (b.descendants ?? -1) - (a.descendants ?? -1), new: (a, b) => b.time - a.time, old: (a, b) => a.time - b.time }
const stories = computed(() => [...(user.value?.stories ?? [])].sort(ORDER[sort.value]))

const load = () =>
  fetchUser(props.id)
    .then((u) => {
      noteMarks(u.stories, live.seenAt)
      user.value = u
    })
    .catch((e) => (error.value = e.message))
load()
// The server decides what is seen, so a new mark means asking again.
watch(
  () => live.seenAt,
  (at, old) => old !== null && load(),
)
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="!user" class="muted">Loading…</p>
  <section v-else class="user">
    <h1>{{ user.id }} <ListToggle :store="follows" kind="user" :value="user.id" off="Follow" on="Following" tip="Show stories in Following from" />
      <ListToggle :store="mutes" kind="user" :value="user.id" off="Mute" on="Muted" tip="Hide stories from" /></h1>
    <p class="meta">created {{ timeAgo(user.created) }} · {{ (user.karma ?? 0).toLocaleString() }} karma · {{ plural(user.submittedCount, 'submission') }}</p>
    <div v-if="user.about" class="text" @click="textLink($event, router)" v-html="user.about"></div>
    <h2 v-if="user.stories.length">Recent stories</h2>
    <nav v-if="user.stories.length > 1" class="sortbar">
      Sort:
      <a v-for="k in ['new', 'points', 'comments', 'old']" :key="k" href="#" :class="{ active: sort === k }" @click.prevent="sort = k">{{ SORTS[k] }}</a>
    </nav>
    <ul class="recent">
      <li v-for="s in stories" :key="s.id" :class="{ seen: s.seen, unseen: live.seenAt && !s.seen, 'has-new': s.seen && s.newComments }">
        <RouterLink :to="`/item/${s.id}`">{{ s.title }}</RouterLink>
        <span class="muted"> · {{ plural(s.score, 'point') }} · {{ plural(s.descendants ?? 0, 'comment') }}<span v-if="s.newComments" class="new-count"> ({{ s.newComments }} new)</span> · {{ timeAgo(s.time) }}</span>
      </li>
    </ul>
    <p><a :href="`https://news.ycombinator.com/user?id=${user.id}`" target="_blank" rel="noopener">View on news.ycombinator.com</a></p>
  </section>
</template>
