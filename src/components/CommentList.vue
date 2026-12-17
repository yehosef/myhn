<script setup>
// The replies under a story or comment.
import Comment from './Comment.vue'

// all: this branch was opened by hand in the "only new" view, so nothing below it starts collapsed.
defineProps({ nodes: Array, parent: Object, all: Boolean })
</script>

<template>
  <ul class="comments">
    <Comment v-for="node in nodes" :key="node.id" :node="node" :parent="parent" :all="all" />
  </ul>
</template>
