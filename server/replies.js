// Replies to the reader's owner on Hacker News.
//
// The owner types their HN username (meta 'me'). A reply is a comment whose parent is one of their items,
// so the check for each comment the sync stores is one lookup in a set of their item ids. A catch-up
// query finds what that misses: replies stored before the name was set, or by the quiet backfill.
// A reply posted before the name was set (less a few days) is stored as already read.
import { run, wall, all, get, IN_IDS } from './db.js'
import { hub } from './hub.js'
import { onStored, enqueue, fetchUserNow } from './sync.js'

const UNREAD_DAYS = 3 // replies this recent when the name is set start out unread
const BACKFILL_ITEMS = 2000 // their newest posts and comments whose replies are fetched
const LIMIT = 100 // replies returned to the page

let me = null
let unreadFrom = 0 // unix seconds
const mine = new Set() // ids of their stories and comments
let sent = ''

const log = (...a) => console.log(new Date().toISOString(), ...a)
const getMeta = async (k) => (await wall('SELECT v FROM meta WHERE k = $k', { k }))[0]?.v ?? null
const setMeta = (k, v) => run('INSERT OR REPLACE INTO meta VALUES ($k, $v)', { k, v: String(v) })

async function loadMine() {
  mine.clear()
  if (!me) return
  const u = (await wall('SELECT submitted FROM users WHERE id = $me', { me }))[0]
  for (const id of u?.submitted ? JSON.parse(u.submitted) : []) mine.add(id)
  for (const r of await wall('SELECT id FROM items WHERE author = $me', { me })) mine.add(r.id)
}

async function add(rows) {
  for (const r of rows) {
    await run(
      `INSERT OR IGNORE INTO replies (id, user_id, read_at) VALUES ($id, $me, $read)`,
      { id: r.id, me, read: (r.time ?? 0) < unreadFrom ? Date.now() : null },
    )
  }
}

async function catchUp() {
  if (!me) return
  await loadMine()
  if (mine.size) {
    const rows = await wall(
      `SELECT id, time FROM items
       WHERE type = 'comment' AND parent ${IN_IDS} AND author <> $me
         AND id NOT IN (SELECT id FROM replies)`,
      { ids: JSON.stringify([...mine]), me },
    )
    await add(rows)
  }
  await announce()
}

async function unreadCount() {
  if (!me) return 0
  const r = await get(
    `SELECT count(*) AS n FROM replies r JOIN items i ON i.id = r.id
     WHERE r.user_id = $me AND r.read_at IS NULL AND NOT i.dead AND NOT i.deleted`,
    { me },
  )
  return r.n
}

export const replyState = async () => ({ user: me, unread: await unreadCount() })

async function announce() {
  const state = await replyState()
  const key = JSON.stringify(state)
  if (key === sent) return
  sent = key
  hub.send('replies', state)
}

export async function listReplies() {
  if (!me) return { user: null, unread: 0, replies: [] }
  const rows = await all(
    `SELECT i.id, i.author, i.time, i.text, r.read_at IS NULL AS unread,
            p.id AS parent_id, p.type AS parent_type, p.title AS parent_title, p.text AS parent_text
     FROM replies r JOIN items i ON i.id = r.id LEFT JOIN items p ON p.id = i.parent
     WHERE r.user_id = $me AND NOT i.dead AND NOT i.deleted
     ORDER BY i.id DESC LIMIT ${LIMIT}`,
    { me },
  )
  const roots = new Map()
  if (rows.length) {
    const found = await all(
      `WITH RECURSIVE up(origin, id, parent, title, depth) AS (
         SELECT id, id, parent, title, 0 FROM items WHERE id ${IN_IDS}
         UNION ALL
         SELECT up.origin, i.id, i.parent, i.title, up.depth + 1 FROM items i JOIN up ON i.id = up.parent WHERE up.depth < 200)
       SELECT origin, id, title FROM up WHERE parent IS NULL`,
      { ids: JSON.stringify(rows.map((r) => r.id)) },
    )
    for (const r of found) roots.set(r.origin, { id: r.id, title: r.title })
  }
  return {
    ...(await replyState()),
    replies: rows.map((r) => ({
      id: r.id,
      by: r.author,
      time: r.time,
      text: r.text,
      unread: !!r.unread,
      parent: r.parent_id ? { id: r.parent_id, type: r.parent_type, title: r.parent_title, text: r.parent_text } : null,
      story: roots.get(r.id) ?? null,
    })),
  }
}

export async function markRepliesRead(ids) {
  await run(`UPDATE replies SET read_at = $ts WHERE read_at IS NULL AND id ${IN_IDS}`, { ts: Date.now(), ids: JSON.stringify(ids) })
  await announce()
  return replyState()
}

// Their recent posts and comments are read again, so their reply lists are current, and whatever
// those list and is not stored gets fetched.
function backfill() {
  for (const id of [...mine].sort((a, b) => b - a).slice(0, BACKFILL_ITEMS)) enqueue(id, 2, true)
}

export async function setReplyUser(name) {
  if (!name) {
    me = null
    mine.clear()
    await setMeta('me', '')
    await announce()
    return replyState()
  }
  try {
    await fetchUserNow(name) // also marks the profile as one the sync keeps fresh
  } catch (e) {
    throw new Error(e.message === 'User not found' ? `Hacker News has no member called ${name}. Names are case-sensitive.` : 'Could not reach Hacker News. Try again.')
  }
  me = name
  unreadFrom = Math.floor(Date.now() / 1000) - UNREAD_DAYS * 86400
  await setMeta('me', me)
  await setMeta('me_unread_from', unreadFrom)
  await catchUp()
  backfill()
  return replyState()
}

export async function startReplies() {
  me = (await getMeta('me')) || null
  unreadFrom = Number(await getMeta('me_unread_from')) || 0
  onStored(async (created) => {
    if (!me) return
    for (const n of created) if (n.author === me) mine.add(n.id)
    const hits = created.filter((n) => n.type === 'comment' && n.author && n.author !== me && mine.has(n.parent))
    if (!hits.length) return
    await add(hits)
    await announce()
  })
  const tick = () => catchUp().catch((e) => log('replies catch-up failed', e.message))
  await tick()
  setInterval(tick, 60_000)
}
