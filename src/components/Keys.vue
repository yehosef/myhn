<script setup>
// Keyboard shortcuts, and the ? button that lists them. j/k move a selection over the stories of a list or
// the comments of a story page; the other keys press the buttons the selected row already has.
import { ref, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const route = useRoute()
const router = useRouter()
const help = ref(false)
let cursor = null // the selected row or comment

const GO = { t: '/top', n: '/new', b: '/best', a: '/ask', l: '/later', s: '/saved', r: '/replies' }
let goAt = 0 // when g was pressed

const rows = () => [...document.querySelectorAll('main li.story')]
const comments = () => [...document.querySelectorAll('main .comment > .self')]
// In two-pane Read later the chosen row is the selection.
const paneRows = () => document.querySelector('main .pane-list')

function select(el) {
  cursor?.removeAttribute('data-kb')
  cursor = el
  el?.setAttribute('data-kb', '')
}
function current() {
  if (paneRows()) return document.querySelector('main .pane-list li.story.selected')
  if (cursor && !cursor.isConnected) select(null)
  return cursor
}

function move(by) {
  const list = rows().length ? rows() : comments()
  if (!list.length) return
  const at = list.indexOf(current())
  let next
  if (at >= 0) next = list[Math.min(list.length - 1, Math.max(0, at + by))]
  else {
    // Nothing selected yet: start with the first one on screen.
    const top = (document.querySelector('.topbar')?.offsetHeight ?? 40) + 30
    next = list.find((el) => el.getBoundingClientRect().top >= top) ?? list[0]
  }
  if (paneRows()) {
    next.click()
    return next.scrollIntoView({ block: 'nearest' })
  }
  select(next)
  const r = next.getBoundingClientRect()
  if (r.top < 90 || r.top > window.innerHeight * 0.7) window.scrollTo(0, r.top + scrollY - 100)
}

const press = (root, selector) => {
  const el = root?.querySelector(selector)
  el?.click()
  return !!el
}

function open() {
  const row = current()
  if (!row?.matches('li.story') || paneRows()) return
  press(row, '.stats a.n') || press(row, '.title a')
}
function article() {
  const row = current()
  if (row?.matches('li.story')) press(row, '.title a')
  else press(document, 'main .item h1 a')
}
function save() {
  const el = current()
  if (el?.matches('.self')) return press(el, 'button.act')
  press(el ?? document.querySelector('main .item > .keep'), '[aria-label="Save"]')
}

// Done in Read later; in Saved, accept the categories and move on to the next row.
function done() {
  const row = current()
  if (press(row, '[aria-label="Done"]')) return
  if (row?.matches('li.story') && press(row, '[aria-label="Accept"]')) {
    const list = rows()
    return select(list[list.indexOf(row) + 1] ?? null)
  }
  press(document.querySelector('main .item > .keep'), '[aria-label="Done"]')
}

const ACTIONS = {
  j: () => move(1),
  k: () => move(-1),
  o: open,
  Enter: open,
  v: article,
  s: save,
  l: () => press(current(), '[aria-label="Read later"]'),
  e: done,
  r: () => press(current()?.matches('.self') ? current() : document.querySelector('main .item > .keep'), 'a.act, a.hn-reply'),
  c: () => current()?.matches('.self') && press(current(), '.toggle'),
  u: () => route.path.startsWith('/item/') && router.back(),
}

function focusSearch(tries = 20) {
  const box = document.querySelector('.lib-search')
  if (box) box.focus()
  else if (tries) setTimeout(() => focusSearch(tries - 1), 100)
}

function onKey(e) {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return
  if (e.key === 'Escape') {
    help.value = false
    return select(null)
  }
  if (e.key === '?') return void (help.value = !help.value)
  if (help.value) return
  // Enter on a focused link or button keeps its own job.
  if (e.key === 'Enter' && e.target.closest?.('a, button, summary')) return
  if (Date.now() - goAt < 1500) {
    goAt = 0
    if (GO[e.key]) return void router.push(GO[e.key])
  }
  if (e.key === 'g') return void (goAt = Date.now())
  if (e.key === '/') {
    e.preventDefault()
    if (route.path !== '/saved') router.push('/saved')
    return focusSearch()
  }
  const act = ACTIONS[e.key]
  if (!act) return
  if (e.repeat && !['j', 'k'].includes(e.key)) return
  if (e.key !== 'Enter' || current()) act()
}

watch(() => route.path, () => select(null))
onMounted(() => document.addEventListener('keydown', onKey))
onUnmounted(() => document.removeEventListener('keydown', onKey))

const GROUPS = [
  ['Move', [['j / k', 'Next / previous story or comment'], ['o or Enter', 'Open the discussion'], ['v', 'Open the article'], ['u', 'Back to the list'], ['Esc', 'Clear the selection']]],
  ['Do', [['s', 'Save / unsave'], ['l', 'Read later'], ['e', 'Done in Read later, Accept in Saved'], ['r', 'Reply on HN'], ['c', 'Collapse / expand the comment']]],
  ['Go', [['g t', 'Top'], ['g n', 'New'], ['g b', 'Best'], ['g a', 'Ask'], ['g l', 'Read later'], ['g s', 'Saved'], ['g r', 'Replies'], ['/', 'Search Saved'], ['?', 'This list']]],
]
</script>

<template>
  <button class="keys-btn" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" @click="help = !help; $event.currentTarget.blur()">?</button>
  <div v-if="help" class="keys-back" @click.self="help = false">
    <div class="keys-help" role="dialog" aria-label="Keyboard shortcuts">
      <template v-for="[name, keys] in GROUPS" :key="name">
        <h3>{{ name }}</h3>
        <dl>
          <template v-for="[key, what] in keys" :key="key">
            <dt><kbd>{{ key }}</kbd></dt>
            <dd>{{ what }}</dd>
          </template>
        </dl>
      </template>
    </div>
  </div>
</template>
