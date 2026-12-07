<script setup>
import { computed } from 'vue'

// data: buckets from posting until now (null = nothing recorded yet). current: the live value, used as the last point.
const props = defineProps({ data: Array, current: Number, kind: String })
const W = 40
const H = 11
const MIN_POINTS = 6 // less than a quarter of the story's life recorded draws a misleading stub

const path = computed(() => {
  if (!props.data) return ''
  const values = props.data.slice()
  if (props.current != null) values[values.length - 1] = props.current
  const known = values.filter((v) => v != null)
  if (known.length < MIN_POINTS) return ''
  const max = Math.max(...known, 1) // from zero, so a flat line near the top means "stopped growing"
  let d = ''
  values.forEach((v, i) => {
    if (v == null) return
    d += `${d ? 'L' : 'M'}${((i / (values.length - 1)) * W).toFixed(1)} ${(H - (v / max) * H + 0.75).toFixed(1)}`
  })
  return d
})
</script>

<template>
  <svg v-if="path" class="spark" :class="kind" :viewBox="`0 0 ${W} ${H + 1.5}`" :width="W" :height="H + 1.5" aria-hidden="true">
    <path :d="path" />
  </svg>
</template>
