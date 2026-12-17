// The reader's two own lists, 'later' and 'saved': which stories are on them, shared by every view.
import { reactive } from 'vue'

// review: saved items whose categories are not accepted yet. removed: { kind, ids } for Undo.
export const saved = reactive({ later: new Set(), saved: new Set(), review: new Set(), removed: null, version: 0 })
// version counts changes the server has taken: lists refetch on it, never ahead of the server.
export const error = reactive({ text: '' })
let undoTimer = null

async function call(method, body) {
  const res = await fetch('/api/saved', { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Server error ${res.status}`)
  return data
}

export async function loadSaved() {
  const d = await call('GET')
  saved.later = new Set(d.later)
  saved.saved = new Set(d.saved)
  saved.review = new Set(d.review)
}

// Change the screen at once; put it right from the server if the change was refused.
async function change(apply, method, body) {
  error.text = ''
  apply()
  try {
    await call(method, body)
    if (body.kind === 'saved' && method === 'POST') await loadSaved() // a new save usually waits for review
  } catch (e) {
    error.text = e.message
    await loadSaved().catch(() => {})
  }
  saved.version++
}

function offerUndo(kind, ids) {
  clearTimeout(undoTimer)
  saved.removed = { kind, ids }
  undoTimer = setTimeout(() => (saved.removed = null), 10_000)
}

export function remove(ids, kind) {
  offerUndo(kind, ids)
  return change(() => ids.forEach((id) => saved[kind].delete(id)), 'DELETE', { kind, ids })
}

export function toggle(id, kind) {
  if (saved[kind].has(id)) return remove([id], kind)
  return change(() => saved[kind].add(id), 'POST', { kind, id })
}

export function undo() {
  const { kind, ids } = saved.removed
  saved.removed = null
  return change(() => ids.forEach((id) => saved[kind].add(id)), 'POST', { kind, ids, undo: true })
}

export const markRead = (id) => call('POST', { id, read: true }).catch(() => {})

loadSaved().catch(() => {})
