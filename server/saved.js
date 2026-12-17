// Stories the reader keeps: 'later' (to read, cleared with Done) and 'saved' (long term; comments too).
// Removing one only stamps removed_at, so it can be undone with its place in the list.
// A saved row keeps a copy of the item, and the reader's own tags, hidden topics and note belong to the
// item (tables my_tags, hidden_tags, my_notes), so they outlast Done, unsave and Undo.
import { all, get, run, IN_IDS } from './db.js'
import { getItemNow } from './sync.js'

export const KINDS = ['later', 'saved']
const USER = 1 // one user until there are accounts

export async function savedIds() {
  const out = { later: [], saved: [] }
  for (const r of await all('SELECT item_id, kind FROM saved WHERE removed_at IS NULL ORDER BY added_at DESC')) out[r.kind]?.push(r.item_id)
  return out
}

const itemRow = async (id) => (await get('SELECT * FROM items WHERE id = $id', { id })) ?? (await getItemNow(id).catch(() => null))

// The story a comment belongs to, by walking up its parents (fetched from HN when not stored).
async function storyOf(item) {
  let cur = item
  for (let i = 0; i < 80 && cur?.type === 'comment' && cur.parent; i++) cur = await itemRow(cur.parent)
  return cur && cur.type !== 'comment' ? cur : null
}

export async function addSaved(id, kind) {
  const item = await itemRow(id)
  if (!item) throw new Error('Story not found')
  if (item.type === 'comment' && kind !== 'saved') throw new Error('Only stories go on Read later')
  const story = item.type === 'comment' ? await storyOf(item) : null
  const copy = {
    item_type: item.type, title: item.title, url: item.url, author: item.author, item_time: item.time,
    text: item.type === 'comment' ? item.text : null, story_id: story?.id ?? null, story_title: story?.title ?? null,
  }
  const row = await get('SELECT removed_at FROM saved WHERE item_id = $id AND kind = $kind', { id, kind })
  if (!row) {
    await run(
      `INSERT INTO saved (item_id, kind, added_at, user_id, item_type, title, url, author, item_time, text, story_id, story_title)
       VALUES ($id, $kind, $ts, ${USER}, $item_type, $title, $url, $author, $item_time, $text, $story_id, $story_title)`,
      { id, kind, ts: Date.now(), ...copy },
    )
  } else if (row.removed_at != null) {
    await run(
      `UPDATE saved SET removed_at = NULL, read_at = NULL, added_at = $ts, item_type = $item_type, title = $title, url = $url,
         author = $author, item_time = $item_time, text = $text, story_id = $story_id, story_title = $story_title
       WHERE item_id = $id AND kind = $kind`,
      { id, kind, ts: Date.now(), ...copy },
    )
  }
}

export const removeSaved = (ids, kind) =>
  run(`UPDATE saved SET removed_at = $ts WHERE kind = $kind AND removed_at IS NULL AND item_id ${IN_IDS}`, { kind, ids: JSON.stringify(ids), ts: Date.now() })

/** Undo of a removal: back in the list where it was. */
export const restoreSaved = (ids, kind) =>
  run(`UPDATE saved SET removed_at = NULL WHERE kind = $kind AND item_id ${IN_IDS}`, { kind, ids: JSON.stringify(ids) })

/** The reader opened it from one of these lists. */
export const markRead = (id) => run('UPDATE saved SET read_at = $ts WHERE item_id = $id AND removed_at IS NULL', { id, ts: Date.now() })

// Latest addition first. The item as stored now, with the copy taken when it was saved (saved_*).
export const savedRows = (kind) =>
  all(
    `SELECT i.*, s.item_id AS saved_id, s.added_at, s.read_at, s.item_type AS saved_type, s.title AS saved_title, s.url AS saved_url,
            s.author AS saved_author, s.item_time AS saved_time, s.text AS saved_text, s.story_id, s.story_title
     FROM saved s LEFT JOIN items i ON i.id = s.item_id
     WHERE s.kind = $kind AND s.removed_at IS NULL ORDER BY s.added_at DESC, s.item_id DESC`,
    { kind },
  )

// Read-later stories that still need their automatic summary. Each story gets at most one.
export const awaitingSummary = async () =>
  (
    await all(
      `SELECT i.id FROM saved s JOIN items i ON i.id = s.item_id
       WHERE s.kind = 'later' AND s.removed_at IS NULL AND s.summarized_at IS NULL AND coalesce(i.url, '') <> ''
         AND NOT EXISTS (SELECT 1 FROM summaries m WHERE m.item_id = i.id)
       ORDER BY s.added_at`,
    )
  ).map((r) => r.id)

export const isLater = async (id) => !!(await get("SELECT 1 AS x FROM saved WHERE item_id = $id AND kind = 'later' AND removed_at IS NULL", { id }))

export const noteSummaryStarted = (id) => run("UPDATE saved SET summarized_at = $ts WHERE item_id = $id AND kind = 'later'", { id, ts: Date.now() })

// ------------------------------------------------------------------ the reader's own tags and notes

/** "Machine Learning!" -> "machine-learning": lowercase letters, digits and single hyphens, at most 40. */
export function cleanTag(t) {
  const s = String(t ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  return /^[a-z0-9-]{1,40}$/.test(s) ? s : null
}

/** Adds mine (own tags, oldest first), note and hidden (hidden topics and names) to items, in place. */
export async function addMine(items) {
  const ids = items.map((s) => s.id).filter(Boolean)
  if (!ids.length) return items
  const p = { ids: JSON.stringify(ids) }
  const [tags, notes, hidden] = await Promise.all([
    all(`SELECT item_id, tag FROM my_tags WHERE user_id = ${USER} AND item_id ${IN_IDS} ORDER BY added_at, tag`, p),
    all(`SELECT item_id, note FROM my_notes WHERE user_id = ${USER} AND item_id ${IN_IDS}`, p),
    all(`SELECT item_id, tag FROM hidden_tags WHERE user_id = ${USER} AND item_id ${IN_IDS}`, p),
  ])
  const group = (rows) => rows.reduce((m, r) => m.set(r.item_id, [...(m.get(r.item_id) ?? []), r.tag]), new Map())
  const mine = group(tags)
  const hid = group(hidden)
  const note = new Map(notes.map((r) => [r.item_id, r.note]))
  for (const s of items) {
    s.mine = mine.get(s.id) ?? []
    s.note = note.get(s.id) ?? ''
    s.hidden = hid.get(s.id) ?? []
  }
  return items
}

/** Hidden topics and names, as a Map of item id -> Set, for leaving them out of every list. */
export async function hiddenTags(ids) {
  if (!ids.length) return new Map()
  const rows = await all(`SELECT item_id, tag FROM hidden_tags WHERE user_id = ${USER} AND item_id ${IN_IDS}`, { ids: JSON.stringify(ids) })
  return rows.reduce((m, r) => m.set(r.item_id, (m.get(r.item_id) ?? new Set()).add(r.tag)), new Map())
}

/** One change to an item's own tags, hidden topics or note. Throws a message for the reader. */
export async function editMine(id, { addTag, removeTag, hideTag, showTag, note }) {
  const ts = Date.now()
  if (addTag !== undefined) {
    const tag = cleanTag(addTag)
    if (!tag) throw new Error('A tag needs a letter or digit')
    await run(`INSERT OR IGNORE INTO my_tags VALUES (${USER}, $id, $tag, $ts)`, { id, tag, ts })
    // Keeping a topic as your own tag: it is no longer hidden.
    await run(`DELETE FROM hidden_tags WHERE user_id = ${USER} AND item_id = $id AND tag = $tag`, { id, tag })
  }
  if (removeTag !== undefined) await run(`DELETE FROM my_tags WHERE user_id = ${USER} AND item_id = $id AND tag = $tag`, { id, tag: String(removeTag) })
  if (hideTag !== undefined) {
    const tag = String(hideTag).slice(0, 60)
    await run(`INSERT OR IGNORE INTO hidden_tags VALUES (${USER}, $id, $tag)`, { id, tag })
  }
  if (showTag !== undefined) await run(`DELETE FROM hidden_tags WHERE user_id = ${USER} AND item_id = $id AND tag = $tag`, { id, tag: String(showTag) })
  if (note !== undefined) {
    const text = String(note).replace(/\r/g, '').trim().slice(0, 4000)
    if (text) await run(`INSERT OR REPLACE INTO my_notes VALUES (${USER}, $id, $text, $ts)`, { id, text, ts })
    else await run(`DELETE FROM my_notes WHERE user_id = ${USER} AND item_id = $id`, { id })
  }
  return mineOf(id)
}

/**
 * What the save panel shows for one item: its own tags, note and hidden topics, every own tag in use
 * (for completion), and suggestions: own tags already used on items that share a topic or name with
 * this one, most shared first. A count over the reader's history; no model call.
 */
export async function mineOf(id) {
  const [s] = await addMine([{ id }])
  const used = await all(`SELECT tag, count(*) AS n FROM my_tags WHERE user_id = ${USER} GROUP BY tag ORDER BY n DESC, tag`)
  const suggest = await all(
    `SELECT m.tag, count(*) AS n FROM tags mine_t
     JOIN tags other ON other.tag = mine_t.tag AND other.item_id <> mine_t.item_id
     JOIN my_tags m ON m.item_id = other.item_id AND m.user_id = ${USER}
     WHERE mine_t.item_id = $id AND m.tag NOT IN (SELECT tag FROM my_tags WHERE user_id = ${USER} AND item_id = $id)
     GROUP BY m.tag ORDER BY n DESC, m.tag LIMIT 8`,
    { id },
  )
  return { id, mine: s.mine, note: s.note, hidden: s.hidden, used: used.map((r) => ({ tag: r.tag, n: r.n })), suggest: suggest.map((r) => r.tag) }
}
