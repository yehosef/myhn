<script setup>
// "Summarize with Claude" for a story's article. The server runs Claude with web access and keeps the result.
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { getSummary, startSummary } from '../api.js'

const props = defineProps({ id: Number })
const state = ref({ status: 'loading' })
const busy = ref(false)
const now = ref(Date.now())
let poll = null
let tick = null

function schedule() {
  clearTimeout(poll)
  if (['queued', 'running'].includes(state.value.status)) poll = setTimeout(refresh, 2000)
}
async function refresh() {
  try {
    state.value = await getSummary(props.id)
  } catch (e) {
    state.value = { status: 'error', error: e.message }
  }
  schedule()
}
async function start(force = false) {
  busy.value = true
  try {
    state.value = await startSummary(props.id, force)
  } catch (e) {
    state.value = { status: 'error', error: e.message }
  } finally {
    busy.value = false
  }
  schedule()
}
onMounted(() => {
  refresh()
  tick = setInterval(() => (now.value = Date.now()), 1000)
})
onUnmounted(() => {
  clearTimeout(poll)
  clearInterval(tick)
})

const waited = computed(() => Math.max(0, Math.floor((now.value - (state.value.startedAt ?? now.value)) / 1000)))
// Plain text only (no HTML from the model): bullets start with "- ", the rest are paragraphs.
const lines = computed(() =>
  (state.value.summary ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (l.startsWith('- ') ? { bullet: true, text: l.slice(2) } : { bullet: false, text: l })),
)
const SOURCES = {
  page: 'the article, read by Claude',
  diffbot: 'the article text from Diffbot',
  firecrawl: 'the article text from Firecrawl',
  search: "a web search on the title (the article couldn't be read)",
  none: "none (the article couldn't be read)",
}
const lead = (t) => t.match(/^(TL;DR:|Worth reading if:)/)?.[0] ?? ''
</script>

<template>
  <section class="summary">
    <button v-if="state.status === 'none'" class="sum-btn" :disabled="busy" @click="start()">✨ Summarize with Claude</button>

    <p v-else-if="state.status === 'queued' || state.status === 'running'" class="sum-wait">
      <span class="spinner"></span>
      {{ state.status === 'queued' ? 'Waiting for a free slot…' : `Reading and summarizing the article… ${waited}s` }}
      <span class="muted">(usually 15 to 60 s, longer if Claude can't open it)</span>
    </p>

    <div v-else-if="state.status === 'done'" class="sum-card">
      <p v-for="(l, i) in lines" :key="i" :class="{ bullet: l.bullet, lead: !l.bullet }">
        <template v-if="lead(l.text)"><strong>{{ lead(l.text) }}</strong>{{ l.text.slice(lead(l.text).length) }}</template>
        <template v-else>{{ l.text }}</template>
      </p>
      <p v-if="state.source" class="sum-foot sum-source muted">
        Source: {{ SOURCES[state.source] ?? state.source }}
        <template v-if="state.tried && state.tried !== 'Claude read the page'"><br />{{ state.tried }}</template>
      </p>
      <p class="sum-foot muted">
        Summarized by Claude ({{ state.model }}) in {{ Math.round(state.seconds) }}s
        <template v-if="state.costUsd != null"> · about ${{ state.costUsd.toFixed(2) }}</template>
        · <button class="link" :disabled="busy" @click="start(true)">Regenerate</button>
      </p>
    </div>

    <p v-else-if="state.status === 'error'" class="sum-error">
      {{ state.error }}
      <button class="link" :disabled="busy" @click="start(true)">Try again</button>
    </p>
  </section>
</template>
