<script setup>
// "Read later" and "Save" for one story: icons on a list row, with words on the story page.
import { saved, toggle, remove } from '../saved.js'

const props = defineProps({ id: Number, labels: Boolean, done: Boolean }) // done: in the Read later list
const later = () => (props.done ? remove([props.id], 'later') : toggle(props.id, 'later'))
</script>

<template>
  <span class="keep" :class="{ labels }">
    <button
      v-if="done"
      class="keep-btn done"
      title="Done: take it off Read later"
      aria-label="Done"
      @click="later"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="m2.5 8.5 3.5 3.5 7.5-8" /></svg>
    </button>
    <button
      v-else
      class="keep-btn"
      :class="{ on: saved.later.has(id) }"
      :aria-pressed="saved.later.has(id)"
      :title="saved.later.has(id) ? 'On Read later (click to take it off)' : 'Read later'"
      aria-label="Read later"
      @click="later"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" /></svg>
      <span v-if="labels">Read later</span>
    </button>
    <button
      class="keep-btn"
      :class="{ on: saved.saved.has(id) }"
      :aria-pressed="saved.saved.has(id)"
      :title="saved.saved.has(id) ? 'Saved (click to remove)' : 'Save'"
      aria-label="Save"
      @click="toggle(id, 'saved')"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 2.5h8v11L8 10.8l-4 2.7Z" /></svg>
      <span v-if="labels">{{ saved.saved.has(id) ? 'Saved' : 'Save' }}</span>
    </button>
  </span>
</template>
