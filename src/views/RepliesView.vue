<script setup>
// Replies to the owner's posts and comments on Hacker News, newest first.
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import Age from '../components/Age.vue'
import UserName from '../components/UserName.vue'
import { live } from '../live.js'
import { setTitle, textLink, localLinks } from '../text.js'

const router = useRouter()
setTitle('Replies')
const data = ref(null)
const error = ref('')
const name = ref('')
const busy = ref(false)
const editing = ref(false)
// Replies that were unread when they reached this page keep their orange bar for the visit.
const fresh = ref(new Set())

async function post(path, body) {
  const res = await fetch(`/api/replies/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error || `Server error ${res.status}`)
  return out
}

let loading = false
let again = false
async function load() {
  if (loading) return void (again = true)
  loading = true
  try {
    const res = await fetch('/api/replies')
    if (!res.ok) throw new Error(`Server error ${res.status}`)
    data.value = await res.json()
    error.value = ''
    for (const r of data.value.replies) if (r.unread) fresh.value.add(r.id)
    markShown()
  } catch (e) {
    error.value = e.message
  } finally {
    loading = false
    if (again) {
      again = false
      load()
    }
  }
}

function markShown() {
  if (document.visibilityState !== 'visible') return
  const ids = data.value?.replies.filter((r) => r.unread).map((r) => r.id) ?? []
  if (!ids.length) return
  data.value.replies.forEach((r) => (r.unread = false))
  post('read', { ids })
    .then((s) => (live.replies = s))
    .catch((e) => (error.value = e.message))
}

async function save(value) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    live.replies = await post('user', { name: value })
    editing.value = false
    fresh.value = new Set()
    await load()
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

function edit() {
  name.value = data.value.user
  editing.value = true
}

load()
watch(() => [live.replies?.unread, live.replies?.user, live.epoch], load)
onMounted(() => document.addEventListener('visibilitychange', markShown))
onUnmounted(() => document.removeEventListener('visibilitychange', markShown))

const asking = computed(() => data.value && (!data.value.user || editing.value))
const excerpt = (html) => new DOMParser().parseFromString((html ?? '').replace(/<p>/g, ' <p>'), 'text/html').body.textContent.trim()
</script>

<template>
  <section class="replies">
    <p v-if="error" class="error">{{ error }}</p>
    <p v-if="!data && !error" class="muted">Loading…</p>
    <template v-if="asking">
      <h1>Replies to you</h1>
      <p class="muted">Enter your Hacker News username to see replies to your posts and comments. No password needed.</p>
      <form @submit.prevent="name.trim() && save(name.trim())">
        <input v-model="name" type="text" placeholder="username" aria-label="Your Hacker News username" autocapitalize="off" autocomplete="off" spellcheck="false" />
        <button type="submit">{{ busy ? 'Checking…' : 'Show my replies' }}</button>
        <template v-if="data.user">
          <button type="button" @click="editing = false">Cancel</button>
          <button type="button" @click="save('')">Turn off</button>
        </template>
      </form>
    </template>
    <template v-else-if="data">
      <p class="muted who">Replies to <b>{{ data.user }}</b> · <button type="button" class="change" @click="edit">change</button></p>
      <p v-if="!data.replies.length" class="muted">No replies found yet. Older ones can take a few minutes to arrive the first time.</p>
      <ul>
        <li v-for="r in data.replies" :key="r.id" :class="{ unseen: fresh.has(r.id) }">
          <div class="meta">
            <UserName v-if="r.by" :name="r.by" />
            <Age :time="r.time" />
            <template v-if="r.story?.title"> · on <RouterLink :to="`/item/${r.story.id}`">{{ r.story.title }}</RouterLink></template>
          </div>
          <RouterLink v-if="r.parent" class="mine" :to="`/item/${r.parent.id}`">
            {{ r.parent.type === 'comment' ? excerpt(r.parent.text) || 'your comment' : 'your post: ' + (r.parent.title ?? '') }}
          </RouterLink>
          <div class="text" @click="textLink($event, router)" v-html="localLinks(r.text)"></div>
          <div class="meta links">
            <RouterLink v-if="r.parent" :to="`/item/${r.parent.id}`">view thread</RouterLink>
            <a class="hn-reply" :href="`https://news.ycombinator.com/reply?id=${r.id}`" target="_blank" rel="noopener"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6.5 3 3 6.5 6.5 10M3 6.5h6.5a3.5 3.5 0 0 1 3.5 3.5v2.5" /></svg>Reply on HN</a>
          </div>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
h1 { font-size: 17px; margin: 8px 0; }
form { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
input { font: inherit; padding: 6px 8px; border: 1px solid #ccc; border-radius: 4px; background: #fff; min-width: 220px; }
form button { font: inherit; padding: 6px 12px; border: 1px solid #ccc; border-radius: 4px; background: #fff; cursor: pointer; }
.who { margin: 0 0 8px; font-size: 12px; }
.change { font: inherit; color: inherit; background: none; border: 0; padding: 0; text-decoration: underline; cursor: pointer; }
ul { list-style: none; margin: 0; padding: 0; }
li { padding: 10px 0 10px 11px; border-top: 1px solid #e6e6dc; border-left: 3px solid transparent; }
li.unseen { border-left-color: var(--accent); background: #fffaf2; }
.mine { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; margin: 6px 0; padding-left: 8px; border-left: 2px solid #ddd; color: var(--muted); font-size: 12px; line-height: 1.4; }
.text { line-height: 1.45; overflow-wrap: anywhere; }
.text :deep(p) { margin: 6px 0 0; }
.text :deep(pre) { overflow-x: auto; }
.links { display: flex; align-items: center; gap: 12px; margin-top: 6px; }
.links .hn-reply { margin-top: 0; order: -1; }
.links a:not(.hn-reply) { color: var(--muted); text-decoration: underline; }
</style>
