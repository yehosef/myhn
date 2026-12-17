<script setup>
// How long ago a story or comment was posted, tinted by age band.
import { computed } from 'vue'
import { timeAgo } from '../api.js'

const props = defineProps({ time: Number }) // unix seconds
const band = computed(() => {
  const hours = (Date.now() / 1000 - props.time) / 3600
  return hours < 3 ? 'fresh' : hours < 12 ? 'today' : hours < 48 ? 'recent' : 'old'
})
</script>

<template>
  <span class="age" :class="band">{{ timeAgo(time) }}</span>
</template>
