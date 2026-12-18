<script setup>
import { ref, inject, provide, computed, watch, nextTick } from 'vue'
import { gapSeconds } from '../api.js'
import Age from './Age.vue'
import { countAll, countNew, hasNew, isNew } from '../tree.js'
import CommentList from './CommentList.vue'
import UserName from './UserName.vue'
import { useRouter } from 'vue-router'
import { textLink, localLinks, plural } from '../text.js'
import { panel, closePanel } from '../mine.js'
import { saved, toggle } from '../saved.js'

// parent: the story or comment this one replies to, for the time between the two.
const props = defineProps({ node: Object, parent: Object })
const router = useRouter()
const expanded = ref(false)
const fresh = inject('freshIds', null)
const onlyNew = inject('onlyNew', null)
const since = inject('since', null)
const mark = computed(() => since?.value ?? 0)

// Written by the story's poster, or by the reader (their HN name from the Replies page).
const op = inject('op', null)
const me = inject('me', null)
const isOp = computed(() => !!props.node.by && props.node.by === op?.value)
const isMe = computed(() => !!props.node.by && props.node.by === me?.value)

// A back-and-forth: someone answers a reply to their own comment (X → Y → X). backTo names who they answer;
// every comment in such an exchange gets a pale edge, so the run of them shows as a chain stepping inward.
const grand = inject('grandparent', null) // the comment the parent replied to
provide('grandparent', computed(() => props.parent))
const backTo = computed(() => {
  const n = props.node
  const p = props.parent
  return n.by && p?.type === 'comment' && p.by && p.by !== n.by && grand?.value?.by === n.by ? p.by : null
})
const inExchange = computed(() => {
  const n = props.node
  if (!n.by) return false
  if (backTo.value) return true
  const p = props.parent
  if (p?.type === 'comment' && p.by && p.by !== n.by && n.children.some((c) => c.by === p.by)) return true
  return n.children.some((c) => c.by && c.by !== n.by && c.children.some((g) => g.by === n.by))
})

// In the "only new" view a comment starts collapsed unless it or something under it is new. The reader's own
// click wins until the view is switched; opening one of these shows its text in full, and its replies start
// collapsed by the same rule.
const chosen = ref(null) // true or false once [+] or [–] was clicked
const opened = ref(false)
const startsCollapsed = computed(() => !!onlyNew?.value && !hasNew(props.node, mark.value))
const collapsed = computed(() => chosen.value ?? startsCollapsed.value)
function toggleCollapsed() {
  if (collapsed.value && startsCollapsed.value) opened.value = true
  chosen.value = !collapsed.value
}
watch(
  () => onlyNew?.value,
  () => {
    chosen.value = null
    opened.value = false
  },
)

// In the "only new" view an older comment is there as context for a newer reply: show its first lines.
const context = computed(() => !!onlyNew?.value && !opened.value && !expanded.value && !isNew(props.node, mark.value))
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

function saveComment() {
  if (panel.id === props.node.id) closePanel()
  toggle(props.node.id, 'saved')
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
    <div class="self" :class="{ seen: mark > 0 && node.time <= mark, unseen: isNew(node, mark), op: isOp, duo: inExchange }">
      <div class="meta">
        <button class="toggle" :aria-expanded="!collapsed" :aria-label="toggleLabel" @click="toggleCollapsed">[{{ collapsed ? '+' : '–' }}]</button>
        <UserName v-if="node.by" :name="node.by" />
        <span v-else>{{ node.dead ? '[flagged]' : '[deleted]' }}</span>
        <span v-if="isOp" class="who-tag op" title="Posted this story">OP</span>
        <span v-if="isMe" class="who-tag me" title="Your comment">you</span>
        <Age :time="node.time" />
        <span v-if="after" class="after" :title="after.title">· {{ after.text }} after</span>
        <span v-if="backTo" class="back-to" :title="`${node.by} is answering ${backTo}, who replied to ${node.by}`">⇄ {{ backTo }}</span>        <span v-if="collapsed && node.children.length" class="muted">({{ countAll(node) }} hidden<span v-if="countNew(node, mark)" class="new-count">, {{ countNew(node, mark) }} new</span>)</span>
        <template v-if="!collapsed && node.by && node.text && !clamped">
          <span class="acts">
            <a class="act" :href="`https://news.ycombinator.com/reply?id=${node.id}`" target="_blank" rel="noopener" title="Reply on Hacker News" aria-label="Reply on Hacker News"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6.5 3 3 6.5 6.5 10M3 6.5h6.5a3.5 3.5 0 0 1 3.5 3.5v2.5" /></svg></a>
            <button class="act" :class="{ on: saved.saved.has(node.id) }" :aria-pressed="saved.saved.has(node.id)" :title="saved.saved.has(node.id) ? 'Saved (click to remove)' : 'Save this comment'" aria-label="Save this comment" @click="saveComment"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 2.5h8v11L8 10.8l-4 2.7Z" /></svg></button>
          </span>
        </template>
      </div>
      <template v-if="!collapsed">
        <template v-if="node.text">
          <div ref="textEl" class="text" :class="{ clamp: clamped }" :title="clamped ? 'Click to read it all' : null" @click="onText" v-html="localLinks(node.text)"></div>
          <button v-if="clamped" class="more" @click="expanded = true">show all</button>
        </template>
        <p v-else class="muted">{{ node.dead ? '[flagged]' : '[deleted]' }}</p>
      </template>
    </div>
    <CommentList v-if="!collapsed && node.children.length" :nodes="node.children" :parent="node" />
  </li>
</template>
