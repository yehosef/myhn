<script setup>
import { computed } from 'vue'

// data: buckets from posting until now (null = nothing recorded yet). current: the live value, used as the last point.
const props = defineProps({ data: Array, current: Number, kind: String })
const W = 40
const H = 11
const MIN_POINTS = 6 // less than a quarter of the story's life recorded draws a misleading stub

const line = computed(() => {
  if (!props.data) return null
  const values = props.data.slice()
  if (props.current != null) values[values.length - 1] = props.current
  const known = values.filter((v) => v != null)
  if (known.length < MIN_POINTS) return null
  const max = Math.max(...known, 1) // from zero, so a flat line near the top means "stopped growing"
  let d = ''
  let x = 0
  let y = 0
  values.forEach((v, i) => {
    if (v == null) return
    x = ((i / (values.length - 1)) * W).toFixed(1)
    y = (H - (v / max) * H + 0.75).toFixed(1)
    d += `${d ? 'L' : 'M'}${x} ${y}`
  })
  return { d, x, y } // x, y: the newest point, marked with a dot beside its number
})
</script>

<template>
  <svg v-if="line" class="spark" :class="kind" :viewBox="`0 0 ${W} ${H + 1.5}`" :width="W" :height="H + 1.5" aria-hidden="true">
    <path :d="line.d" />
    <circle :cx="line.x" :cy="line.y" r="1.9" />
  </svg>
</template>
