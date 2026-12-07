<script setup>
// The replies under a story or comment. In the "only new" view, neighbouring threads with nothing new
// in them are folded into one line.
import { ref, computed, inject } from 'vue'
import Comment from './Comment.vue'
import { hasNew, countAll } from '../tree.js'

// all: this branch was opened by hand, so nothing below it is folded.
const props = defineProps({ nodes: Array, parent: Object, all: Boolean })
const onlyNew = inject('onlyNew', null)
const since = inject('since', null)
const revealed = ref(new Set())

const rows = computed(() => {
  const out = []
  for (const node of props.nodes) {
    const open = revealed.value.has(node.id)
    if (!onlyNew?.value || props.all || open || hasNew(node, since?.value ?? 0)) {
      out.push({ key: node.id, node, open: props.all || open })
      continue
    }
    const prev = out[out.length - 1]
    if (prev?.fold) prev.fold.push(node)
    else out.push({ key: `fold-${node.id}`, fold: [node] })
  }
  return out
})
const total = (nodes) => nodes.reduce((a, n) => a + 1 + countAll(n), 0)
const reveal = (nodes) => (revealed.value = new Set([...revealed.value, ...nodes.map((n) => n.id)]))
</script>

<template>
  <ul class="comments">
    <template v-for="r in rows" :key="r.key">
      <li v-if="r.fold" class="fold">
        <button @click="reveal(r.fold)">+ {{ total(r.fold) }} older comment{{ total(r.fold) > 1 ? 's' : '' }}</button>
      </li>
      <Comment v-else :node="r.node" :parent="parent" :all="r.open" />
    </template>
  </ul>
</template>
