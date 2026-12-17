// Keeps items.root: for every stored comment, the id of the story it is under. Counting a story's comments
// by this column costs about the same however much is stored; walking the replies level by level does not.
// A comment can be stored before its parent, so those wait here until the parent arrives.
import { run, wall, IN_IDS } from './db.js'

const waiting = new Map() // parent id -> ids of stored comments under it whose story is not known yet
const CHUNK = 2_000

function wake(id, into) {
  const kids = waiting.get(id)
  if (!kids) return
  waiting.delete(id)
  for (const kid of kids) into.set(kid, id)
}

/**
 * Call after a batch of items is stored. comments: [{ id, parent }] that may still lack a story id.
 * arrived: ids that are stored (with a type) for the first time, whose waiting replies can now be resolved.
 */
export async function linkRoots(comments, arrived = []) {
  let todo = new Map(comments.map((c) => [c.id, c.parent]))
  for (const id of arrived) wake(id, todo)
  while (todo.size) {
    const parents = new Map(
      (await wall(`SELECT id, type, root FROM items WHERE id ${IN_IDS}`, { ids: JSON.stringify([...new Set(todo.values())]) })).map((r) => [r.id, r]),
    )
    const solved = new Map()
    for (let before = -1; before !== solved.size; ) {
      before = solved.size
      for (const [id, parent] of todo) {
        const p = parents.get(parent)
        const root = solved.get(parent) ?? (p?.type ? (p.type === 'comment' ? p.root : p.id) : null)
        if (root == null) continue
        solved.set(id, root)
        todo.delete(id)
      }
    }
    for (const [id, parent] of todo) {
      if (!waiting.has(parent)) waiting.set(parent, new Set())
      waiting.get(parent).add(id)
    }
    todo = new Map()
    const rows = [...solved]
    for (let i = 0; i < rows.length; i += CHUNK) {
      const part = rows.slice(i, i + CHUNK)
      await run(
        `UPDATE items SET root = v.root
         FROM (VALUES ${part.map((_, j) => `(CAST($${j * 2 + 1} AS INTEGER), CAST($${j * 2 + 2} AS INTEGER))`).join(',')}) AS v(id, root)
         WHERE items.id = v.id`,
        part.flat(),
      )
    }
    for (const [id] of rows) wake(id, todo)
  }
}

// At startup: whatever was left without one, by a restart or because its parent had not come yet.
await linkRoots(await wall("SELECT id, parent FROM items WHERE type = 'comment' AND root IS NULL AND parent IS NOT NULL"))
