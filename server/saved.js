// Stories the reader keeps: 'later' (to read, cleared with Done) and 'saved' (long term; comments too).
// Removing one only stamps removed_at, so it can be undone with its place in the list.
// A saved row keeps a copy of the item, and the reader's own tags, hidden topics and note belong to the
// item (tables my_tags, hidden_tags, my_notes), so they outlast Done, unsave and Undo.
import { all, get, run, IN_IDS } from './db.js'
import { getItemNow } from './sync.js'

export const KINDS = ['later', 'saved']

export async function savedIds(user) {
  const out = { later: [], saved: [], review: [] } // review: saved, categories not accepted yet
  const rows = await all(
    `SELECT s.item_id, s.kind, r.item_id IS NULL AS unreviewed
     FROM saved s LEFT JOIN reviewed r ON r.user_id = s.user_id AND r.item_id = s.item_id
     WHERE s.user_id = $user AND s.removed_at IS NULL ORDER BY s.added_at DESC`,
    { user },
  )
  for (const r of rows) {
    out[r.kind]?.push(r.item_id)
    if (r.kind === 'saved' && r.unreviewed) out.review.push(r.item_id)
  }
  return out
}

const itemRow = async (id) => (await get('SELECT * FROM items WHERE id = $id', { id })) ?? (await getItemNow(id).catch(() => null))

// The story a comment belongs to, by walking up its parents (fetched from HN when not stored).
async function storyOf(item) {
  let cur = item
  for (let i = 0; i < 80 && cur?.type === 'comment' && cur.parent; i++) cur = await itemRow(cur.parent)
  return cur && cur.type !== 'comment' ? cur : null
}

export async function addSaved(user, id, kind) {
  const item = await itemRow(id)
  if (!item) throw new Error('Story not found')
  if (item.type === 'comment' && kind !== 'saved') throw new Error('Only stories go on Read later')
  const story = item.type === 'comment' ? await storyOf(item) : null
  const copy = {
    item_type: item.type, title: item.title, url: item.url, author: item.author, item_time: item.time,
    text: item.type === 'comment' ? item.text : null, story_id: story?.id ?? null, story_title: story?.title ?? null,
  }
  const row = await get('SELECT removed_at FROM saved WHERE user_id = $user AND item_id = $id AND kind = $kind', { user, id, kind })
  if (!row) {
    await run(
      `INSERT INTO saved (item_id, kind, added_at, user_id, item_type, title, url, author, item_time, text, story_id, story_title)
       VALUES ($id, $kind, $ts, $user, $item_type, $title, $url, $author, $item_time, $text, $story_id, $story_title)`,
      { user, id, kind, ts: Date.now(), ...copy },
    )
  } else if (row.removed_at != null) {
    await run(
      `UPDATE saved SET removed_at = NULL, read_at = NULL, added_at = $ts, item_type = $item_type, title = $title, url = $url,
         author = $author, item_time = $item_time, text = $text, story_id = $story_id, story_title = $story_title
       WHERE user_id = $user AND item_id = $id AND kind = $kind`,
      { user, id, kind, ts: Date.now(), ...copy },
    )
  }
}

export const removeSaved = (user, ids, kind) =>
  run(`UPDATE saved SET removed_at = $ts WHERE user_id = $user AND kind = $kind AND removed_at IS NULL AND item_id ${IN_IDS}`, { user, kind, ids: JSON.stringify(ids), ts: Date.now() })

/** Undo of a removal: back in the list where it was. */
export const restoreSaved = (user, ids, kind) =>
  run(`UPDATE saved SET removed_at = NULL WHERE user_id = $user AND kind = $kind AND item_id ${IN_IDS}`, { user, kind, ids: JSON.stringify(ids) })

/** The reader opened it from one of these lists. */
export const markRead = (user, id) => run('UPDATE saved SET read_at = $ts WHERE user_id = $user AND item_id = $id AND removed_at IS NULL', { user, id, ts: Date.now() })

// Search and tag counts run in the database, so only the page on screen is read in full.
const ORDERS = {
  points: 'coalesce(score, -1) DESC,',
  comments: 'coalesce(descendants, -1) DESC,',
  new: 'time DESC,',
  old: 'time ASC,',
}
const plainText = (col) => {
  let e = `regexp_replace(coalesce(${col}, ''), '<[^>]+>', ' ', 'g')`
  e = `replace(replace(replace(${e}, '&#x27;', chr(39)), '&quot;', '"'), '&amp;', '&')`
  return `regexp_replace(${e}, '&[a-z#0-9]+;', ' ', 'g')`
}
const HOST = String.raw`regexp_extract(lower(coalesce(b.url, '')), '^[a-z][a-z0-9+.-]*://(?:[^/@?#]*@)?(?:www\.)?([^/:?#]+)', 1)`

/**
 * One page of a person's Read later or Saved list. q: words that must all appear in the title, site, author,
 * text, tags, names, own tags, note or summary. tag: an own tag or topic, or '-' for items not reviewed yet.
 * Returns the ids on the page, the length of the filtered list, and for the searched list the own tags with
 * their counts and how many items wait for review (facets, for the side column).
 */
export async function savedPage(user, kind, { sort, tag, q, offset, limit }) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const p = { user, kind, offset, limit }
  if (tag && tag !== '-') p.tag = tag
  words.forEach((w, i) => (p[`w${i}`] = w))
  const search = words.length
    ? `, words_of AS (
         SELECT item_id, string_agg(tag, chr(10)) AS t FROM (SELECT item_id, tag FROM vis UNION ALL SELECT item_id, tag FROM mine) GROUP BY item_id
       ),
       hay AS (
         SELECT b.id, lower(concat_ws(chr(10), b.title, b.story_title, ${HOST}, b.by_, ${plainText('b.text')}, w.t, n.note, m.summary)) AS h
         FROM base b
         LEFT JOIN words_of w ON w.item_id = b.id
         LEFT JOIN my_notes n ON n.user_id = $user AND n.item_id = b.id
         LEFT JOIN summaries m ON m.item_id = b.id
       ),
       found AS MATERIALIZED (
         SELECT b.* FROM base b JOIN hay ON hay.id = b.id WHERE ${words.map((_, i) => `contains(hay.h, $w${i})`).join(' AND ')}
       )`
    : ', found AS (SELECT * FROM base)'
  const tagged = !tag
    ? 'true'
    : tag === '-'
      ? 'id NOT IN (SELECT item_id FROM reviewed WHERE user_id = $user)'
      : "id IN (SELECT item_id FROM mine WHERE tag = $tag UNION ALL SELECT item_id FROM vis WHERE kind = 'topic' AND tag = $tag)"
  const rows = await all(
    `WITH base AS MATERIALIZED (
       SELECT s.item_id AS id, s.added_at, s.story_title, i.score, i.descendants,
              coalesce(i.time, s.item_time) AS time
              ${words.length ? ', coalesce(i.title, s.title) AS title, coalesce(i.url, s.url) AS url, coalesce(i.author, s.author) AS by_, coalesce(i.text, s.text) AS text' : ''}
       FROM saved s LEFT JOIN items i ON i.id = s.item_id
       WHERE s.user_id = $user AND s.kind = $kind AND s.removed_at IS NULL
     ),
     mine AS MATERIALIZED (
       SELECT item_id, tag FROM my_tags WHERE user_id = $user AND item_id IN (SELECT id FROM base)
     ),
     vis AS MATERIALIZED (
       SELECT t.item_id, t.tag, t.kind FROM tags t JOIN tagged g ON g.item_id = t.item_id
       WHERE t.item_id IN (SELECT id FROM base)
         AND NOT EXISTS (SELECT 1 FROM hidden_tags h WHERE h.user_id = $user AND h.item_id = t.item_id AND h.tag = t.tag)
     )
     ${search},
     kept AS MATERIALIZED (SELECT * FROM found WHERE ${tagged})
     SELECT 'mine' AS what, tag, count(*) AS n, NULL AS id FROM mine WHERE item_id IN (SELECT id FROM found) GROUP BY tag
     UNION ALL
     SELECT 'review', NULL, count(*), NULL FROM found WHERE id NOT IN (SELECT item_id FROM reviewed WHERE user_id = $user)
     UNION ALL
     SELECT 'total', NULL, count(*), NULL FROM kept
     UNION ALL
     SELECT 'page', NULL, ord, id FROM (
       SELECT id, row_number() OVER (ORDER BY ${ORDERS[sort] ?? ''} added_at DESC, id DESC) AS ord FROM kept ORDER BY ord LIMIT $limit OFFSET $offset)`,
    p,
  )
  const facet = (what) =>
    rows
      .filter((r) => r.what === what)
      .map((r) => ({ tag: r.tag, n: r.n }))
      .sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag))
  const one = (what) => rows.find((r) => r.what === what)?.n ?? 0
  return {
    ids: rows.filter((r) => r.what === 'page').sort((a, b) => a.n - b.n).map((r) => r.id),
    total: one('total'),
    facets: { mine: facet('mine'), review: one('review') },
  }
}

/** The items as stored now, with the copy taken when each was saved (saved_*), in the order of `ids`. */
export async function savedRows(user, kind, ids) {
  if (!ids.length) return []
  const rows = await all(
    `SELECT i.*, s.item_id AS saved_id, s.added_at, s.read_at, s.item_type AS saved_type, s.title AS saved_title, s.url AS saved_url,
            s.author AS saved_author, s.item_time AS saved_time, s.text AS saved_text, s.story_id, s.story_title
     FROM saved s LEFT JOIN items i ON i.id = s.item_id
     WHERE s.user_id = $user AND s.kind = $kind AND s.removed_at IS NULL AND s.item_id ${IN_IDS}`,
    { user, kind, ids: JSON.stringify(ids) },
  )
  const byId = new Map(rows.map((r) => [r.saved_id, r]))
  return ids.map((id) => byId.get(id)).filter(Boolean)
}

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
export async function addMine(items, user) {
  const ids = items.map((s) => s.id).filter(Boolean)
  if (!ids.length) return items
  const p = { user, ids: JSON.stringify(ids) }
  const [tags, notes, hidden] = await Promise.all([
    all(`SELECT item_id, tag FROM my_tags WHERE user_id = $user AND item_id ${IN_IDS} ORDER BY added_at, tag`, p),
    all(`SELECT item_id, note FROM my_notes WHERE user_id = $user AND item_id ${IN_IDS}`, p),
    all(`SELECT item_id, tag FROM hidden_tags WHERE user_id = $user AND item_id ${IN_IDS}`, p),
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

/** One change to an item's own tags, hidden topics or note. Throws a message for the reader. */
export async function editMine(user, id, { addTag, removeTag, hideTag, showTag, note, accept }) {
  const ts = Date.now()
  if (accept) {
    // The topics showing on the item become the reader's categories. The review mark goes last, so a failure
    // part of the way leaves the item waiting.
    await run(
      `INSERT OR IGNORE INTO my_tags
       SELECT $user, t.item_id, t.tag, $ts FROM tags t JOIN tagged g ON g.item_id = t.item_id
       WHERE t.item_id = $id AND t.kind = 'topic'
         AND NOT EXISTS (SELECT 1 FROM hidden_tags h WHERE h.user_id = $user AND h.item_id = t.item_id AND h.tag = t.tag)`,
      { user, id, ts },
    )
    await run('INSERT OR IGNORE INTO reviewed VALUES ($user, $id, $ts)', { user, id, ts })
  }
  if (addTag !== undefined) {
    const tag = cleanTag(addTag)
    if (!tag) throw new Error('A tag needs a letter or digit')
    await run(`INSERT OR IGNORE INTO my_tags VALUES ($user, $id, $tag, $ts)`, { user, id, tag, ts })
    // Keeping a topic as your own tag: it is no longer hidden.
    await run(`DELETE FROM hidden_tags WHERE user_id = $user AND item_id = $id AND tag = $tag`, { user, id, tag })
  }
  if (removeTag !== undefined) {
    const p = { user, id, tag: String(removeTag) }
    await run(`DELETE FROM my_tags WHERE user_id = $user AND item_id = $id AND tag = $tag`, p)
    // A removed category that is also a topic would otherwise come back as a suggestion.
    await run(`INSERT OR IGNORE INTO hidden_tags SELECT $user, item_id, tag FROM tags WHERE item_id = $id AND tag = $tag AND kind = 'topic'`, p)
  }
  if (hideTag !== undefined) {
    const tag = String(hideTag).slice(0, 60)
    await run(`INSERT OR IGNORE INTO hidden_tags VALUES ($user, $id, $tag)`, { user, id, tag })
  }
  if (showTag !== undefined) await run(`DELETE FROM hidden_tags WHERE user_id = $user AND item_id = $id AND tag = $tag`, { user, id, tag: String(showTag) })
  if (note !== undefined) {
    const text = String(note).replace(/\r/g, '').trim().slice(0, 4000)
    if (text) await run(`INSERT OR REPLACE INTO my_notes VALUES ($user, $id, $text, $ts)`, { user, id, text, ts })
    else await run(`DELETE FROM my_notes WHERE user_id = $user AND item_id = $id`, { user, id })
  }
  return mineOf(user, id)
}

/**
 * What the save panel shows for one item: its own tags, note and hidden topics, every own tag in use
 * (for completion), and suggestions: own tags already used on items that share a topic or name with
 * this one, most shared first. A count over the reader's history; no model call.
 */
export async function mineOf(user, id) {
  const [s] = await addMine([{ id }], user)
  const used = await all(`SELECT tag, count(*) AS n FROM my_tags WHERE user_id = $user GROUP BY tag ORDER BY n DESC, tag`, { user })
  const suggest = await all(
    `SELECT m.tag, count(*) AS n FROM tags mine_t
     JOIN tags other ON other.tag = mine_t.tag AND other.item_id <> mine_t.item_id
     JOIN my_tags m ON m.item_id = other.item_id AND m.user_id = $user
     WHERE mine_t.item_id = $id AND m.tag NOT IN (SELECT tag FROM my_tags WHERE user_id = $user AND item_id = $id)
     GROUP BY m.tag ORDER BY n DESC, m.tag LIMIT 8`,
    { user, id },
  )
  return { id, mine: s.mine, note: s.note, hidden: s.hidden, used: used.map((r) => ({ tag: r.tag, n: r.n })), suggest: suggest.map((r) => r.tag) }
}
