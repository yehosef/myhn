<script setup>
// The replies under a story or comment.
import Comment from './Comment.vue'

defineProps({ nodes: Array, parent: Object })
</script>

<template>
  <ul class="comments">
    <Comment v-for="node in nodes" :key="node.id" :node="node" :parent="parent" />
  </ul>
</template>
