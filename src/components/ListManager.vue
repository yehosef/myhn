<script setup>
// Lists what is on a list and adds more: a username, or anything with a dot (a domain or a URL).
import { ref } from 'vue'

const props = defineProps({ store: Object, placeholder: String, button: String, empty: String })
const text = ref('')
const error = ref('')
const busy = ref(false)

async function add() {
  if (!text.value.trim()) return
  busy.value = true
  error.value = ''
  try {
    await props.store.add(text.value)
    text.value = ''
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="follow-manager">
    <form @submit.prevent="add">
      <input v-model="text" :placeholder="placeholder" :disabled="busy" />
      <button :disabled="busy || !text.trim()">{{ button }}</button>
    </form>
    <p v-if="error" class="error">{{ error }}</p>
    <ul v-if="store.state.list.length" class="chips">
      <li v-for="f in store.state.list" :key="f.kind + f.value" :class="f.kind">
        <RouterLink v-if="f.kind === 'user'" :to="`/user/${f.value}`">{{ f.value }}</RouterLink>
        <span v-else>{{ f.value }}</span>
        <button :title="`Remove ${f.value}`" @click="store.remove(f.kind, f.value)">×</button>
      </li>
    </ul>
    <p v-else-if="store.state.loaded" class="muted">{{ empty }}</p>
  </section>
</template>
