// Stories the reader keeps: 'later' (to read, cleared with Done) and 'saved' (long term).
// Removing one only stamps removed_at, so it can be undone with its place in the list.
import { all, get, run, IN_IDS } from './db.js'

export const KINDS = ['later', 'saved']

export async function savedIds() {
  const out = { later: [], saved: [] }
  for (const r of await all('SELECT item_id, kind FROM saved WHERE removed_at IS NULL ORDER BY added_at DESC')) out[r.kind]?.push(r.item_id)
  return out
}

export async function addSaved(id, kind) {
  if (!(await get('SELECT 1 AS x FROM items WHERE id = $id', { id }))) throw new Error('Story not found')
  const row = await get('SELECT removed_at FROM saved WHERE item_id = $id AND kind = $kind', { id, kind })
  if (!row) await run('INSERT INTO saved (item_id, kind, added_at) VALUES ($id, $kind, $ts)', { id, kind, ts: Date.now() })
  else if (row.removed_at != null) {
    await run('UPDATE saved SET removed_at = NULL, read_at = NULL, added_at = $ts WHERE item_id = $id AND kind = $kind', { id, kind, ts: Date.now() })
  }
}

export const removeSaved = (ids, kind) =>
  run(`UPDATE saved SET removed_at = $ts WHERE kind = $kind AND removed_at IS NULL AND item_id ${IN_IDS}`, { kind, ids: JSON.stringify(ids), ts: Date.now() })

/** Undo of a removal: back in the list where it was. */
export const restoreSaved = (ids, kind) =>
  run(`UPDATE saved SET removed_at = NULL WHERE kind = $kind AND item_id ${IN_IDS}`, { kind, ids: JSON.stringify(ids) })

/** The reader opened it from one of these lists. */
export const markRead = (id) => run('UPDATE saved SET read_at = $ts WHERE item_id = $id AND removed_at IS NULL', { id, ts: Date.now() })

// Latest addition first.
export const savedRows = (kind) =>
  all(
    `SELECT i.*, s.added_at, s.read_at FROM saved s JOIN items i ON i.id = s.item_id
     WHERE s.kind = $kind AND s.removed_at IS NULL ORDER BY s.added_at DESC, i.id DESC`,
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
