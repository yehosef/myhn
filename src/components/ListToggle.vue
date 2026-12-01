<script setup>
// Toggle for one user or domain on a list (follow or mute).
import { ref, computed } from 'vue'

const props = defineProps({ store: Object, kind: String, value: String, on: String, off: String, tip: String })
const error = ref('')
const busy = ref(false)
const active = computed(() => props.store.has(props.kind, props.value))

async function toggle() {
  busy.value = true
  error.value = ''
  try {
    if (active.value) await props.store.remove(props.kind, props.value)
    else await props.store.add(props.value)
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <button
    v-if="store.state.loaded"
    class="follow-btn"
    :class="{ on: active }"
    :disabled="busy"
    :title="error || (active ? `Undo: ${value}` : `${tip} ${value}`)"
    @click="toggle"
  >
    {{ error ? 'Failed' : active ? on : off }}
  </button>
</template>
