<script setup>
// A member's name with their karma, and a small card with more on hover or keyboard focus.
import { ref, computed, watchEffect } from 'vue'
import { people, wantKarma, fetchPerson } from '../people.js'
import { shortNumber, karmaLevel } from '../karma.js'
import { agoSeconds } from '../api.js'
import { live } from '../live.js'

const props = defineProps({ name: String })
watchEffect(() => live.nameKarma && wantKarma(props.name))
const karma = computed(() => (live.nameKarma ? people[props.name] : undefined))

const card = ref(null)
const open = ref(false)
let timer = null
function show() {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    open.value = true
    try {
      card.value = await fetchPerson(props.name)
    } catch {
      open.value = false
    }
  }, 300)
}
function hide() {
  clearTimeout(timer)
  open.value = false
}
const joined = computed(() => agoSeconds(Math.floor(Date.now() / 1000 - card.value.created)).replace(' ago', ''))
const count = (n, one, many) => `${shortNumber(n)} ${n === 1 ? one : many}`
</script>

<template>
  <span class="who" @mouseenter="show" @mouseleave="hide" @focusin="show" @focusout="hide" @keydown.escape="hide">
    <RouterLink :to="`/user/${name}`">{{ name }}</RouterLink>
    <span v-if="karma != null" class="who-karma"> (<span :class="karmaLevel(karma).key">{{ shortNumber(karma) }}</span>)</span>
    <span v-if="open && card" class="who-card" role="tooltip">
      <b>{{ name }}</b>
      <span v-if="card.karma != null">{{ shortNumber(card.karma) }} karma</span>
      <span v-if="card.karma != null" :class="karmaLevel(card.karma).key">{{ karmaLevel(card.karma).says }}</span>
      <span v-if="card.created">member for {{ joined }}</span>
      <span v-if="card.submissions != null">{{ count(card.submissions, 'post or comment', 'posts and comments') }} on HN</span>
      <span class="muted">Stored here: {{ count(card.stories, 'story', 'stories') }}, {{ count(card.comments, 'comment', 'comments') }}</span>
    </span>
  </span>
</template>
