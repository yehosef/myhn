<script setup>
import { ref, inject, computed, watch, nextTick } from 'vue'
import { gapSeconds } from '../api.js'
import Age from './Age.vue'
import { countAll, countNew, isNew } from '../tree.js'
import CommentList from './CommentList.vue'
import UserName from './UserName.vue'
import { useRouter } from 'vue-router'
import { textLink, localLinks, plural } from '../text.js'
import SavePanel from './SavePanel.vue'
import { panel, openPanel, closePanel } from '../mine.js'
import { saved, toggle } from '../saved.js'

// parent: the story or comment this one replies to, for the time between the two.
// all: opened by hand in the "only new" view, so show it and everything under it in full.
const props = defineProps({ node: Object, parent: Object, all: Boolean })
const router = useRouter()
const collapsed = ref(false)
const expanded = ref(false)
const fresh = inject('freshIds', null)
const onlyNew = inject('onlyNew', null)
const since = inject('since', null)
const mark = computed(() => since?.value ?? 0)

// In the "only new" view an older comment is there as context for a newer reply: show its first lines.
const context = computed(() => !!onlyNew?.value && !props.all && !expanded.value && !isNew(props.node, mark.value))
// Only text that is longer than the shortened height gets cut and offers "show all".
const textEl = ref(null)
const long = ref(false)
watch(
  [context, textEl],
  () => nextTick(() => {
    const el = textEl.value
    if (el) long.value = el.scrollHeight > parseFloat(getComputedStyle(el).fontSize) * 2.9 + 4
  }),
  { immediate: true },
)
const clamped = computed(() => context.value && long.value)

// A click on shortened text opens it; once open, links in it behave as links.
function onText(event) {
  if (clamped.value) {
    event.preventDefault()
    expanded.value = true
  } else textLink(event, router)
}
const toggleLabel = computed(() => {
  const n = countAll(props.node)
  return `${collapsed.value ? 'Expand' : 'Collapse'} comment by ${props.node.by ?? 'unknown'}${n ? ` and ${plural(n, 'reply', 'replies')}` : ''}`
})

// Saving a comment opens its tag panel; once saved, the same button reopens it.
async function saveComment() {
  if (saved.saved.has(props.node.id)) return panel.id === props.node.id ? closePanel() : openPanel(props.node.id)
  await toggle(props.node.id, 'saved')
  if (saved.saved.has(props.node.id)) openPanel(props.node.id)
}

const after = computed(() => {
  const p = props.parent
  if (!p?.time || !props.node.time) return null
  const what = p.type === 'comment' ? 'parent comment' : 'story'
  return { text: gapSeconds(props.node.time - p.time), title: `Posted ${gapSeconds(props.node.time - p.time)} after the ${what}` }
})
</script>

<template>
  <li class="comment" :class="{ fresh: fresh?.has(node.id) }">
    <div class="self" :class="{ seen: mark > 0 && node.time <= mark, unseen: isNew(node, mark) }">
      <div class="meta">
        <button class="toggle" :aria-expanded="!collapsed" :aria-label="toggleLabel" @click="collapsed = !collapsed">[{{ collapsed ? '+' : '–' }}]</button>
        <UserName v-if="node.by" :name="node.by" />
        <span v-else>{{ node.dead ? '[flagged]' : '[deleted]' }}</span>
        <Age :time="node.time" />
        <span v-if="after" class="after" :title="after.title">· {{ after.text }} after</span>
        <span v-if="collapsed && node.children.length" class="muted">({{ countAll(node) }} hidden<span v-if="countNew(node, mark)" class="new-count">, {{ countNew(node, mark) }} new</span>)</span>
      </div>
      <template v-if="!collapsed">
        <template v-if="node.text">
          <div ref="textEl" class="text" :class="{ clamp: clamped }" :title="clamped ? 'Click to read it all' : null" @click="onText" v-html="localLinks(node.text)"></div>
          <button v-if="clamped" class="more" @click="expanded = true">show all</button>
        </template>
        <p v-else class="muted">{{ node.dead ? '[flagged]' : '[deleted]' }}</p>
        <a v-if="node.by && node.text && !clamped" class="hn-reply" :href="`https://news.ycombinator.com/reply?id=${node.id}`" target="_blank" rel="noopener"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6.5 3 3 6.5 6.5 10M3 6.5h6.5a3.5 3.5 0 0 1 3.5 3.5v2.5" /></svg>Reply on HN</a>
        <button v-if="node.by && node.text && !clamped" class="hn-reply save-comment" :class="{ on: saved.saved.has(node.id) }" :title="saved.saved.has(node.id) ? 'Saved: your tags and note' : 'Save this comment and tag it'" @click="saveComment"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 2.5h8v11L8 10.8l-4 2.7Z" /></svg>{{ saved.saved.has(node.id) ? 'Saved' : 'Save' }}</button>
        <SavePanel v-if="panel.id === node.id" :item="node" />
      </template>
    </div>
    <CommentList v-if="!collapsed && node.children.length" :nodes="node.children" :parent="node" :all="all" />
  </li>
</template>
