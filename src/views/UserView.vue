<script setup>
import { ref, computed } from 'vue'
import { fetchUser, timeAgo, SORTS } from '../api.js'
import ListToggle from '../components/ListToggle.vue'
import { follows, mutes } from '../follows.js'
import { isSeen, isUnseen } from '../live.js'

const props = defineProps({ id: String })
const user = ref(null)
const error = ref('')
const sort = ref('new')
const ORDER = { points: (a, b) => (b.score ?? -1) - (a.score ?? -1), comments: (a, b) => (b.descendants ?? -1) - (a.descendants ?? -1), new: (a, b) => b.time - a.time, old: (a, b) => a.time - b.time }
const stories = computed(() => [...(user.value?.stories ?? [])].sort(ORDER[sort.value]))

fetchUser(props.id)
  .then((u) => (user.value = u))
  .catch((e) => (error.value = e.message))
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="!user" class="muted">Loading…</p>
  <section v-else class="user">
    <h1>{{ user.id }} <ListToggle :store="follows" kind="user" :value="user.id" off="Follow" on="Following" tip="Show stories in Following from" />
      <ListToggle :store="mutes" kind="user" :value="user.id" off="Mute" on="Muted" tip="Hide stories from" /></h1>
    <p class="meta">created {{ timeAgo(user.created) }} · {{ user.karma }} karma · {{ user.submittedCount.toLocaleString() }} submissions</p>
    <div v-if="user.about" class="text" v-html="user.about"></div>
    <h2 v-if="user.stories.length">Recent stories</h2>
    <nav v-if="user.stories.length > 1" class="sortbar">
      Sort:
      <a v-for="k in ['new', 'points', 'comments', 'old']" :key="k" href="#" :class="{ active: sort === k }" @click.prevent="sort = k">{{ SORTS[k] }}</a>
    </nav>
    <ul class="recent">
      <li v-for="s in stories" :key="s.id" :class="{ seen: isSeen(s.time), unseen: isUnseen(s.time) }">
        <RouterLink :to="`/item/${s.id}`">{{ s.title }}</RouterLink>
        <span class="muted"> · {{ s.score }} points · {{ s.descendants ?? 0 }} comments<span v-if="s.newComments" class="new-count"> ({{ s.newComments }} new)</span> · {{ timeAgo(s.time) }}</span>
      </li>
    </ul>
    <p><a :href="`https://news.ycombinator.com/user?id=${user.id}`" target="_blank" rel="noopener">View on news.ycombinator.com</a></p>
  </section>
</template>
