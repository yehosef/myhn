<script setup>
// The article summary under a Read later row: the short line, with the rest one click away.
import { ref, computed } from 'vue'
import { startSummary } from '../api.js'

const props = defineProps({ id: Number, state: Object })
const emit = defineEmits(['changed'])
const open = ref(false)
const failed = ref('')

const lines = computed(() =>
  (props.state.summary ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean),
)
async function start(force) {
  failed.value = ''
  try {
    await startSummary(props.id, force)
    emit('changed')
  } catch (e) {
    failed.value = e.message
  }
}
</script>

<template>
  <div class="row-summary">
    <template v-if="state.status === 'done'">
      <p>{{ lines[0] }} <button v-if="lines.length > 1" class="link" :aria-expanded="open" @click="open = !open">{{ open ? 'less' : 'more' }}</button></p>
      <template v-if="open">
        <p v-for="(l, i) in lines.slice(1)" :key="i" :class="{ bullet: l.startsWith('- ') }">{{ l.replace(/^- /, '') }}</p>
      </template>
    </template>
    <p v-else-if="state.status === 'queued' || state.status === 'running'" class="muted"><span class="spinner"></span> Summarizing…</p>
    <p v-else-if="state.status === 'error'" class="muted">Summary failed: {{ state.error }} <button class="link" @click="start(true)">Try again</button></p>
    <p v-else><button class="link" @click="start(false)">Summarize</button></p>
    <p v-if="failed" class="error">{{ failed }}</p>
  </div>
</template>
