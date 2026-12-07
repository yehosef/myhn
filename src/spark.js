// Sparkline data for list rows, fetched after a list has rendered so it never delays the page.
import { reactive } from 'vue'

const MAX_AGE_MS = 60_000
const CHUNK = 300
export const sparks = reactive({}) // id -> { score: [..], comments: [..] }
const asked = new Map() // id -> when it was last requested

export async function loadSparks(ids) {
  const now = Date.now()
  const due = ids.filter((id) => now - (asked.get(id) ?? 0) > MAX_AGE_MS)
  for (const id of due) asked.set(id, now)
  for (let i = 0; i < due.length; i += CHUNK) {
    const part = due.slice(i, i + CHUNK)
    try {
      const res = await fetch(`/api/spark?ids=${part.join(',')}`)
      if (!res.ok) throw new Error(res.status)
      Object.assign(sparks, await res.json())
    } catch {
      for (const id of part) asked.delete(id) // ask again next time
    }
  }
}
