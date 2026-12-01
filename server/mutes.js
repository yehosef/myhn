// Muted users and domains: their stories are left out of every list.
import { all, run } from './db.js'

export const listMutes = () => all('SELECT kind, value, created_at AS "createdAt" FROM mutes ORDER BY kind DESC, value')

export async function addMute(kind, value) {
  await run('INSERT OR IGNORE INTO mutes VALUES ($kind, $value, $ts)', { kind, value, ts: Date.now() })
  return { kind, value }
}

export const removeMute = (kind, value) => run('DELETE FROM mutes WHERE kind = $kind AND value = $value', { kind, value })

export const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** Returns a predicate: true when a story row (author, url) is muted. */
export async function mutedFilter() {
  const rows = await listMutes()
  const users = new Set(rows.filter((m) => m.kind === 'user').map((m) => m.value))
  const domains = rows.filter((m) => m.kind === 'domain').map((m) => m.value)
  const fn = (r) => {
    if (users.has(r.author)) return true
    if (!domains.length || !r.url) return false
    const h = hostOf(r.url)
    return domains.some((d) => h === d || h.endsWith('.' + d))
  }
  fn.active = users.size > 0 || domains.length > 0
  return fn
}
