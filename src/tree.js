// Counting over a comment tree ({ time, by, children }). "New" means posted since the seen mark.
import { isUnseen } from './live.js'

const isNew = (n) => !!n.by && isUnseen(n.time) // deleted and flagged comments have no author and never count
export const countAll = (n) => n.children.reduce((a, c) => a + 1 + countAll(c), 0)
export const countNew = (n) => n.children.reduce((a, c) => a + (isNew(c) ? 1 : 0) + countNew(c), 0)
export const hasNew = (n) => isNew(n) || n.children.some(hasNew)
export { isNew }
