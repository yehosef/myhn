// "Mark seen", used by the header button and the one after each page of a list, with a short chance to take it back.
import { reactive } from 'vue'
import { setSeen } from './live.js'

export const seenUi = reactive({ undo: null, error: '' }) // undo: the mark that was replaced
let timer = null

/** Without `at`: mark everything up to now. With it: put that mark back. Resolves to whether it worked. */
export async function markSeen(at) {
  seenUi.error = ''
  clearTimeout(timer)
  try {
    const r = await setSeen(at)
    seenUi.undo = at == null ? r.prev : null
    timer = setTimeout(() => (seenUi.undo = null), 10_000)
    return true
  } catch (e) {
    seenUi.error = e.message
    return false
  }
}
