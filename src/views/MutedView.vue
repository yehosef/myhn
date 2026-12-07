<script setup>
import ListManager from '../components/ListManager.vue'
import { mutes } from '../follows.js'
import { setTitle } from '../text.js'
setTitle('Muted')
</script>

<template>
  <h1 class="page-title">Muted</h1>
  <p class="muted">Stories from these users and sites are left out of every list. Comments and user pages are not affected.</p>
  <ListManager
    :store="mutes"
    placeholder="Mute a username or a site (example.com)"
    button="Mute"
    empty="Nothing muted. You can also mute with the Mute button on a story page or a member’s page."
  />
</template>
