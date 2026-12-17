// The reader's own tags, notes and hidden topics on saved items, and which item's tag panel is open.
import { reactive } from 'vue'

// id: the item whose tag panel is open, one at a time. closed counts closings: Saved refetches on it,
// since its tag column and filter depend on the tags just edited.
export const panel = reactive({ id: null, closed: 0 })

export const openPanel = (id) => {
  if (panel.id !== null && panel.id !== id) panel.closed++
  panel.id = id
}
export const closePanel = () => {
  if (panel.id === null) return
  panel.id = null
  panel.closed++
}

async function call(id, body) {
  const res = await fetch(`/api/mine/${id}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Server error ${res.status}`)
  return data
}

// { mine, note, hidden, used: [{ tag, n }], suggest, tags, tagNames, tagsUnsure, tagged }
export const getMine = (id) => call(id)
// change: one of { addTag | removeTag | hideTag | showTag | note }
export const editMine = (id, change) => call(id, change)

/** Same rule as the server: "Machine Learning!" -> "machine-learning". */
export const cleanTag = (t) =>
  String(t ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
