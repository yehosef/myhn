// Discussion karma for list rows, fetched after a list has rendered so it never delays the page.
import { reactive } from 'vue'

const MAX_AGE_MS = 60_000
const RETRY_MS = 4000 // while the server is still looking people up
const MAX_TRIES = 15
const CHUNK = 300
export const karmas = reactive({}) // id -> { discussion, perPerson, total, comments, commenters, known }
const asked = new Map() // id -> when it was last requested

export async function loadListKarma(ids, tries = 0) {
  const now = Date.now()
  const due = ids.filter((id) => now - (asked.get(id) ?? 0) > MAX_AGE_MS)
  for (const id of due) asked.set(id, now)
  const partial = []
  for (let i = 0; i < due.length; i += CHUNK) {
    const part = due.slice(i, i + CHUNK)
    try {
      const res = await fetch(`/api/karma?ids=${part.join(',')}`)
      if (!res.ok) throw new Error(res.status)
      const data = await res.json()
      Object.assign(karmas, data)
      partial.push(...part.filter((id) => data[id] && data[id].known < data[id].commenters))
    } catch {
      for (const id of part) asked.delete(id) // ask again next time
    }
  }
  if (partial.length && tries < MAX_TRIES) {
    setTimeout(() => {
      for (const id of partial) asked.delete(id)
      loadListKarma(partial, tries + 1)
    }, RETRY_MS)
  }
}

export const karmaTip = (k) =>
  [
    "Average karma of the person behind each comment (someone who writes five comments counts five times).",
    `${k.comments.toLocaleString()} comments from ${k.commenters.toLocaleString()} people.`,
    k.perPerson != null ? `Average per person: ${k.perPerson.toLocaleString()}. Combined: ${k.total.toLocaleString()}.` : "",
    k.known < k.commenters ? `${k.known} of ${k.commenters} people looked up so far.` : "",
  ].filter(Boolean).join("\n")

// Karma levels, for coloring the number beside a name. The first two edges are what HN unlocks (flagging
// at 31, downvoting comments at 501); the top two split the rest of the people who comment.
const LEVELS = [
  { from: 25000, key: 'k4', says: 'Very high karma (25k+)' },
  { from: 5000, key: 'k3', says: 'High karma (5k to 25k)' },
  { from: 501, key: 'k2', says: 'Can downvote comments (501+)' },
  { from: 31, key: 'k1', says: 'Can flag, no downvoting yet (31 to 500)' },
  { from: -Infinity, key: 'k0', says: "Can't flag yet (under 31)" },
]
export const karmaLevel = (n) => LEVELS.find((l) => n >= l.from)

// 950 -> "950", 18,400 -> "18k", 5,968,963 -> "6.0M"
export function shortNumber(n) {
  if (n < 1000) return String(n)
  if (n < 999_500) return `${n < 9950 ? (n / 1000).toFixed(1) : Math.round(n / 1000)}k`
  return `${(n / 1e6).toFixed(1)}M`
}
