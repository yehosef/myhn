<script setup>
// The buttons for one story. On a list row: icons for Read later (Done in the Read later list) and Save.
// On the story itself (labels): Done while the story is on Read later, and Save.
import { saved, toggle, remove, undo } from '../saved.js'

const props = defineProps({ id: Number, labels: Boolean, done: Boolean }) // done: in the Read later list
const later = () => (props.done ? remove([props.id], 'later') : toggle(props.id, 'later'))
</script>

<template>
  <span class="keep" :class="{ labels }">
    <button
      v-if="labels ? saved.later.has(id) : done"
      class="keep-btn done"
      title="Done: take it off Read later"
      aria-label="Done"
      @click="later"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="m2.5 8.5 3.5 3.5 7.5-8" /></svg>
      <span v-if="labels">Done</span>
    </button>
    <button
      v-else-if="labels && saved.removed?.kind === 'later' && saved.removed.ids.includes(id)"
      class="keep-btn"
      title="Put it back on Read later"
      @click="undo"
    >Undo Done</button>
    <button
      v-else-if="!labels"
      class="keep-btn"
      :class="{ on: saved.later.has(id) }"
      :aria-pressed="saved.later.has(id)"
      :title="saved.later.has(id) ? 'On Read later (click to take it off)' : 'Read later'"
      aria-label="Read later"
      @click="later"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" /></svg>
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
    <a v-if="labels" class="hn-reply story" :href="`https://news.ycombinator.com/item?id=${id}`" target="_blank" rel="noopener"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6.5 3 3 6.5 6.5 10M3 6.5h6.5a3.5 3.5 0 0 1 3.5 3.5v2.5" /></svg>Reply on HN</a>
  </span>
</template>
