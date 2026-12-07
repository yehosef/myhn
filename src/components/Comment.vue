<script setup>
import { ref, inject, computed } from 'vue'
import { timeAgo, gapSeconds } from '../api.js'
import { isSeen } from '../live.js'
import { countAll, countNew, isNew } from '../tree.js'
import CommentList from './CommentList.vue'

// parent: the story or comment this one replies to, for the time between the two.
// all: opened by hand in the "only new" view, so show it and everything under it in full.
const props = defineProps({ node: Object, parent: Object, all: Boolean })
const collapsed = ref(false)
const expanded = ref(false)
const fresh = inject('freshIds', null)
const onlyNew = inject('onlyNew', null)

// In the "only new" view an older comment is there as context for a newer reply: show its first lines.
const clamped = computed(() => !!onlyNew?.value && !props.all && !expanded.value && !isNew(props.node))

const after = computed(() => {
  const p = props.parent
  if (!p?.time || !props.node.time) return null
  const what = p.type === 'comment' ? 'parent comment' : 'story'
  return { text: gapSeconds(props.node.time - p.time), title: `Posted ${gapSeconds(props.node.time - p.time)} after the ${what}` }
})
</script>

<template>
  <li class="comment" :class="{ fresh: fresh?.has(node.id) }">
    <div class="self" :class="{ seen: isSeen(node.time), unseen: isNew(node) }">
      <div class="meta">
        <button class="toggle" @click="collapsed = !collapsed">[{{ collapsed ? '+' : '–' }}]</button>
        <RouterLink v-if="node.by" :to="`/user/${node.by}`">{{ node.by }}</RouterLink>
        <span v-else>{{ node.dead ? '[flagged]' : '[deleted]' }}</span>
        {{ timeAgo(node.time) }}
        <span v-if="after" class="after" :title="after.title">· {{ after.text }} after</span>
        <span v-if="collapsed && node.children.length" class="muted">({{ countAll(node) }} hidden<span v-if="countNew(node)" class="new-count">, {{ countNew(node) }} new</span>)</span>
      </div>
      <template v-if="!collapsed">
        <div v-if="node.text" class="text" :class="{ clamp: clamped }" :title="clamped ? 'Click to read it all' : null" @click="clamped && (expanded = true)" v-html="node.text"></div>
        <p v-else class="muted">{{ node.dead ? '[flagged]' : '[deleted]' }}</p>
      </template>
    </div>
    <CommentList v-if="!collapsed && node.children.length" :nodes="node.children" :parent="node" :all="all" />
  </li>
</template>
