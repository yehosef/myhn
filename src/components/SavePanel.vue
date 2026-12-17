<script setup>
// Opens under an item right after it is saved, or from its tag button: the reader's own tags (with
// completion and suggestions), the automatic topics (keep one as an own tag, or hide it), and a note.
// Changes are stored at once and copied onto the item object, so the row behind updates with them.
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { getMine, editMine, closePanel, cleanTag } from '../mine.js'
import { live } from '../live.js'

const props = defineProps({ item: Object })
const data = ref(null)
const error = ref('')
const input = ref('')
const note = ref('')
const field = ref(null)
let poll = null
let tries = 0

function take(d) {
  data.value = d
  Object.assign(props.item, { mine: d.mine, note: d.note, hidden: d.hidden, tags: d.tags, tagNames: d.tagNames, tagsUnsure: d.tagsUnsure })
}

async function load() {
  try {
    const d = await getMine(props.item.id)
    take(d)
    if (note.value === '' || note.value === d.note) note.value = d.note
    // Topics are being found for a new save: look again for up to a minute.
    clearTimeout(poll)
    if (!d.tagged && live.status?.tagging?.on && tries++ < 20) poll = setTimeout(load, 3000)
  } catch (e) {
    error.value = e.message
  }
}

async function change(c) {
  error.value = ''
  try {
    take(await editMine(props.item.id, c))
  } catch (e) {
    error.value = e.message
  }
}

const typed = computed(() => cleanTag(input.value))
// Own tags already used elsewhere that start with what is typed, most used first.
const completions = computed(() => {
  const t = typed.value
  if (!t || !data.value) return []
  return data.value.used.filter((u) => u.tag.startsWith(t) && !data.value.mine.includes(u.tag)).slice(0, 6)
})

async function add(tag = input.value) {
  const t = cleanTag(tag)
  if (!t) return
  input.value = ''
  await change({ addTag: t })
  field.value?.focus()
}
function onKey(e) {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault()
    add()
  } else if (e.key === 'Tab' && completions.value.length) {
    e.preventDefault()
    input.value = completions.value[0].tag
  } else if (e.key === 'Backspace' && !input.value && data.value?.mine.length) {
    change({ removeTag: data.value.mine.at(-1) })
  }
}
const saveNote = () => note.value.trim() !== (data.value?.note ?? '') && change({ note: note.value })

async function done() {
  if (input.value.trim()) await add()
  await saveNote()
  closePanel()
}
const onEsc = (e) => e.key === 'Escape' && done()

onMounted(() => {
  load()
  nextTick(() => field.value?.focus())
  window.addEventListener('keydown', onEsc)
})
onUnmounted(() => {
  clearTimeout(poll)
  window.removeEventListener('keydown', onEsc)
  saveNote()
})
const topics = computed(() => (data.value?.tags ?? []).filter((t) => !data.value.mine.includes(t)))
const finding = computed(() => data.value && !data.value.tagged && live.status?.tagging?.on)
</script>

<template>
  <div class="save-panel" @click.stop>
    <div class="sp-row">
      <span class="sp-label">Your tags</span>
      <span class="sp-tags">
        <span v-for="t in data?.mine ?? []" :key="t" class="tag mine">{{ t }}<button class="x" :title="`Remove the tag ${t}`" @click="change({ removeTag: t })">×</button></span>
        <input
          ref="field"
          v-model="input"
          class="sp-input"
          :placeholder="data?.mine.length ? 'add another' : 'add a tag, Enter to add, Tab completes'"
          aria-label="Add a tag"
          maxlength="60"
          @keydown="onKey"
        />
      </span>
    </div>
    <div v-if="completions.length" class="sp-row sp-sub">
      <span class="sp-label"></span>
      <span class="sp-tags">
        <button v-for="c in completions" :key="c.tag" class="tag add" :title="`Used on ${c.n} item${c.n === 1 ? '' : 's'}`" @click="add(c.tag)">{{ c.tag }}</button>
      </span>
    </div>
    <div v-else-if="data?.suggest.length" class="sp-row sp-sub">
      <span class="sp-label">Suggested</span>
      <span class="sp-tags">
        <button v-for="t in data.suggest" :key="t" class="tag add" title="One of your tags on items with the same topics" @click="add(t)">+ {{ t }}</button>
      </span>
    </div>
    <div class="sp-row">
      <span class="sp-label">Topics</span>
      <span class="sp-tags">
        <span v-for="t in topics" :key="t" class="tag auto">
          <button class="keep-topic" :title="`Keep ${t} as your own tag`" @click="add(t)">{{ t }}</button><button class="x" :title="`Hide ${t} on this item`" @click="change({ hideTag: t })">×</button>
        </span>
        <span v-if="finding" class="muted">Finding topics…</span>
        <span v-else-if="data && !topics.length && !data.tagged" class="muted">No topics yet<template v-if="!live.status?.tagging?.on"> (tagging is off)</template></span>
        <span v-for="t in data?.hidden ?? []" :key="`h-${t}`" class="tag hidden-tag" :title="`Hidden. Click to show ${t} again`"><button class="keep-topic" @click="change({ showTag: t })">{{ t }}</button></span>
      </span>
    </div>
    <div class="sp-row">
      <span class="sp-label">Note</span>
      <textarea v-model="note" class="sp-note" rows="2" maxlength="4000" placeholder="Why you kept it (searchable)" @blur="saveNote"></textarea>
    </div>
    <div class="sp-foot">
      <span v-if="error" class="error">{{ error }}</span>
      <span class="muted">Click a topic to keep it as your tag · × hides it</span>
      <button class="sp-done" @click="done">Done</button>
    </div>
  </div>
</template>
