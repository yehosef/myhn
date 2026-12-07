// Karma shown next to names. Names asked for in the same moment go to the server in one request.
import { reactive } from 'vue'

const CHUNK = 200
const MAX_TRIES = 8
const RETRY_MS = 3000 // while the server is still looking someone up
const MAX_AGE_MS = 10 * 60_000
export const people = reactive({}) // name -> karma (number)
const asked = new Map() // name -> when last asked
const tries = new Map()
let queue = new Set()
let timer = null

export function wantKarma(name) {
  if (!name || Date.now() - (asked.get(name) ?? 0) < MAX_AGE_MS) return
  asked.set(name, Date.now())
  queue.add(name)
  timer ??= setTimeout(flush, 30)
}

async function flush() {
  timer = null
  const names = [...queue]
  queue = new Set()
  for (let i = 0; i < names.length; i += CHUNK) {
    const part = names.slice(i, i + CHUNK)
    try {
      const res = await fetch(`/api/people?names=${part.join(',')}`)
      if (!res.ok) throw new Error(res.status)
      const data = await res.json()
      Object.assign(people, data)
      const missing = part.filter((n) => !(n in data) && (tries.get(n) ?? 0) < MAX_TRIES)
      if (missing.length) {
        setTimeout(() => {
          for (const n of missing) {
            tries.set(n, (tries.get(n) ?? 0) + 1)
            asked.delete(n)
            wantKarma(n)
          }
        }, RETRY_MS)
      }
    } catch {
      for (const n of part) asked.delete(n)
    }
  }
}

/** For the hover card: { karma, created, submissions, stories, comments }. */
export async function fetchPerson(name) {
  const res = await fetch(`/api/person?name=${encodeURIComponent(name)}`)
  if (!res.ok) throw new Error(res.status)
  return res.json()
}
