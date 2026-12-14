<script setup>
// A header group shrunk to its current choice; hovering or clicking it lists the others.
import { ref, onMounted, onUnmounted } from 'vue'

defineProps({ label: String, name: String, on: Boolean })

const el = ref(null)
const button = ref(null)
const open = ref(false)
let hovered = false // opened by the mouse arriving: the click that follows must not close it

function enter(e) {
  if (e.pointerType !== 'mouse' || open.value) return
  open.value = hovered = true
}
function leave(e) {
  if (e.pointerType === 'mouse') open.value = hovered = false
}
function click() {
  open.value = hovered || !open.value
  hovered = false
}
function escape() {
  open.value = false
  button.value.focus()
}
const outside = (e) => !el.value.contains(e.target) && (open.value = false)
const focusLeft = (e) => e.relatedTarget && !el.value.contains(e.relatedTarget) && (open.value = false)
onMounted(() => document.addEventListener('pointerdown', outside))
onUnmounted(() => document.removeEventListener('pointerdown', outside))
</script>

<template>
  <div ref="el" class="hmenu" @pointerenter="enter" @pointerleave="leave" @keydown.esc="escape" @focusout="focusLeft">
    <button ref="button" class="hmenu-button" :class="{ on }" :aria-expanded="open" :aria-label="`${name}: ${label}`" :title="name" @click="click">
      {{ label }} <span aria-hidden="true">▾</span>
    </button>
    <!-- Any choice closes the list. -->
    <div v-if="open" class="hmenu-list" @click="open = false"><slot /></div>
  </div>
</template>
