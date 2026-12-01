// Followed users and domains, and the feed of their stories (newest first).
import { all, run } from './db.js'
import { fetchUserNow, ensureItems } from './sync.js'

const USER_RE = /^[A-Za-z0-9_-]{2,15}$/
const DOMAIN_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/

/** Accepts "pg", "https://www.example.com/a/b" or "example.com"; anything with a dot is a domain. */
export function parseTarget(raw) {
  const t = String(raw ?? '').trim()
  if (USER_RE.test(t) && !t.includes('.')) return { kind: 'user', value: t }
  const host = t
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/:?#].*$/, '')
    .replace(/^www\./, '')
  if (DOMAIN_RE.test(host)) return { kind: 'domain', value: host }
  return null
}

export const listFollows = () => all('SELECT kind, value, created_at AS "createdAt" FROM follows ORDER BY kind DESC, value')

export async function addFollow(kind, value) {
  if (kind === 'user') {
    // Confirms the user exists and stores their recent submissions so their stories show up at once.
    await fetchUserNow(value)
    const u = (await all('SELECT id, submitted FROM users WHERE lower(id) = lower($id)', { id: value }))[0]
    if (u) {
      value = u.id
      ensureItems(JSON.parse(u.submitted ?? '[]').slice(0, 100), { timeoutMs: 20_000 }).catch(() => {})
    }
  }
  await run('INSERT OR IGNORE INTO follows VALUES ($kind, $value, $ts)', { kind, value, ts: Date.now() })
  return { kind, value }
}

export const removeFollow = (kind, value) => run('DELETE FROM follows WHERE kind = $kind AND value = $value', { kind, value })

// A story matches a followed domain when its host is that domain or one of its subdomains. `contains`
// narrows the candidates cheaply; the host check removes look-alikes such as "notgithub.com".
const MATCH = `
  SELECT i.*, f.kind AS why_kind, f.value AS why_value,
    regexp_replace(regexp_extract(lower(i.url), '^[a-z][a-z0-9+.-]*://(?:[^/@]*@)?([^/:?#]+)', 1), '^www\\.', '') AS host
  FROM items i
  JOIN follows f ON (f.kind = 'user' AND i.author = f.value) OR (f.kind = 'domain' AND contains(lower(i.url), f.value))
  WHERE i.type IN ('story', 'poll') AND NOT i.dead AND NOT i.deleted`

const ORDER = {
  new: 'time DESC, id DESC',
  old: 'time ASC, id ASC',
  points: 'score DESC NULLS LAST, time DESC, id DESC',
  comments: 'descendants DESC NULLS LAST, time DESC, id DESC',
}

export async function followsPage(page, pageSize, sort = 'new', min = 0, count = 1) {
  const rows = await all(
    `SELECT * EXCLUDE (host), count(*) OVER () AS total FROM (
       SELECT * FROM (${MATCH})
       WHERE (why_kind = 'user' OR host = why_value OR ends_with(host, '.' || why_value))
         AND ($min <= 0 OR score >= $min)
         AND NOT EXISTS (
           SELECT 1 FROM mutes m
           WHERE (m.kind = 'user' AND m.value = author) OR (m.kind = 'domain' AND (host = m.value OR ends_with(host, '.' || m.value)))
         )
       QUALIFY row_number() OVER (PARTITION BY id ORDER BY (why_kind = 'user') DESC) = 1
     ) ORDER BY ${ORDER[sort] ?? ORDER.new} LIMIT $limit OFFSET $offset`,
    { limit: pageSize * count, offset: (page - 1) * pageSize, min },
  )
  return { total: rows[0]?.total ?? 0, rows }
}
