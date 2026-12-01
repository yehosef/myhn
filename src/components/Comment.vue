<script setup>
import { ref, inject, computed } from 'vue'
import { timeAgo, gapSeconds } from '../api.js'

// parent: the story or comment this one replies to, for the time between the two.
const props = defineProps({ node: Object, parent: Object })
const collapsed = ref(false)
const fresh = inject('freshIds', null)

const after = computed(() => {
  const p = props.parent
  if (!p?.time || !props.node.time) return null
  const what = p.type === 'comment' ? 'parent comment' : 'story'
  return { text: gapSeconds(props.node.time - p.time), title: `Posted ${gapSeconds(props.node.time - p.time)} after the ${what}` }
})

const count = (n) => n.children.reduce((a, c) => a + 1 + count(c), 0)
</script>

<template>
  <li class="comment" :class="{ fresh: fresh?.has(node.id) }">
    <div class="meta">
      <button class="toggle" @click="collapsed = !collapsed">[{{ collapsed ? '+' : '–' }}]</button>
      <RouterLink v-if="node.by" :to="`/user/${node.by}`">{{ node.by }}</RouterLink>
      <span v-else>[deleted]</span>
      {{ timeAgo(node.time) }}
      <span v-if="after" class="after" :title="after.title">· {{ after.text }} after</span>
      <span v-if="collapsed && node.children.length" class="muted">({{ count(node) }} hidden)</span>
    </div>
    <template v-if="!collapsed">
      <div v-if="node.text" class="text" v-html="node.text"></div>
      <p v-else class="muted">[deleted]</p>
      <ul v-if="node.children.length" class="comments">
        <Comment v-for="c in node.children" :key="c.id" :node="c" :parent="node" />
      </ul>
    </template>
  </li>
</template>
