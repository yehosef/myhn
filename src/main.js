import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import StoryList from './views/StoryList.vue'
import ItemView from './views/ItemView.vue'
import UserView from './views/UserView.vue'
import LaterView from './views/LaterView.vue'
import RepliesView from './views/RepliesView.vue'
import SavedView from './views/SavedView.vue'
import { FEEDS, SORTS } from './api.js'
import { startLive } from './live.js'
import './style.css'

const routes = [
  { path: '/', redirect: '/top' },
  { path: '/later', component: LaterView },
  { path: '/replies', component: RepliesView },
  { path: '/saved', component: SavedView },
  ...Object.keys(FEEDS).filter((feed) => feed !== 'later' && feed !== 'saved').map((feed) => ({
    path: `/${feed}`,
    component: StoryList,
    props: (route) => ({ feed, sort: route.query.sort in SORTS ? route.query.sort : '', tag: typeof route.query.tag === 'string' ? route.query.tag : '' }),
  })),
  { path: '/item/:id', component: ItemView, props: true },
  { path: '/user/:id', component: UserView, props: true },
  { path: '/:rest(.*)*', redirect: '/top' },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: (to, from, saved) => saved || { top: 0 },
})

startLive()
createApp(App).use(router).mount('#app')
