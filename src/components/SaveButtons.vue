<script setup>
// The buttons for one story or comment. On a list row: icons for Read later (Done in the Read later list,
// with Done and save beside it), Save, and once saved, Tags. On the item itself (labels): Done and Done and
// save while it is on Read later, Save, and Tags. Saving opens the tag panel (SavePanel) under the item.
import { saved, toggle, remove, undo, doneAndSave } from '../saved.js'
import { panel, openPanel, closePanel } from '../mine.js'

const props = defineProps({ id: Number, labels: Boolean, done: Boolean, comment: Boolean }) // done: in the Read later list
const later = () => (props.done ? remove([props.id], 'later') : toggle(props.id, 'later'))
async function save() {
  const was = saved.saved.has(props.id)
  await toggle(props.id, 'saved')
  if (was) panel.id === props.id && closePanel()
  else if (saved.saved.has(props.id)) openPanel(props.id)
}
const tags = () => (panel.id === props.id ? closePanel() : openPanel(props.id))
// On the item page the story stays in view after Done, so its panel can open there.
async function doneSave() {
  await doneAndSave(props.id)
  if (props.labels) openPanel(props.id)
}
const onLater = () => (props.labels ? saved.later.has(props.id) : props.done)
</script>

<template>
  <span class="keep" :class="{ labels }">
    <button
      v-if="onLater()"
      class="keep-btn done"
      title="Done: take it off Read later"
      aria-label="Done"
      @click="later"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="m2.5 8.5 3.5 3.5 7.5-8" /></svg>
      <span v-if="labels">Done</span>
    </button>
    <button
      v-if="onLater()"
      class="keep-btn done"
      title="Done and save: take it off Read later and keep it in Saved"
      aria-label="Done and save"
      @click="doneSave"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 2.5h8v11L8 10.8l-4 2.7Z" /><path d="m5.8 6.6 1.7 1.7 3-3.3" /></svg>
      <span v-if="labels">Done and save</span>
    </button>
    <button
      v-else-if="labels && saved.removed?.kind === 'later' && saved.removed.ids.includes(id)"
      class="keep-btn"
      title="Put it back on Read later"
      @click="undo"
    >Undo Done</button>
    <button
      v-else-if="!labels && !comment"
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
      :title="saved.saved.has(id) ? 'Saved (click to remove)' : 'Save, then tag it'"
      aria-label="Save"
      @click="save"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 2.5h8v11L8 10.8l-4 2.7Z" /></svg>
      <span v-if="labels">{{ saved.saved.has(id) ? 'Saved' : 'Save' }}</span>
    </button>
    <button
      v-if="saved.saved.has(id)"
      class="keep-btn"
      :class="{ on: panel.id === id }"
      :aria-expanded="panel.id === id"
      title="Your tags and note"
      aria-label="Tags and note"
      @click="tags"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M2.5 2.5h5.2l6 6-5.2 5.2-6-6Z" /><circle cx="5.3" cy="5.3" r="0.9" /></svg>
      <span v-if="labels">Tags</span>
    </button>
    <a v-if="labels && !comment" class="hn-reply story" :href="`https://news.ycombinator.com/item?id=${id}`" target="_blank" rel="noopener"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6.5 3 3 6.5 6.5 10M3 6.5h6.5a3.5 3.5 0 0 1 3.5 3.5v2.5" /></svg>Reply on HN</a>
  </span>
</template>
