// Counting over a comment tree ({ time, by, children }). `since` is the moment after which a comment is
// new: the later of the seen mark and the last visit to the story; 0 = nothing to compare with.
// Deleted and flagged comments have no author and never count.
export const isNew = (n, since) => !!n.by && since > 0 && n.time > since
export const countAll = (n) => n.children.reduce((a, c) => a + 1 + countAll(c), 0)
export const countNew = (n, since) => n.children.reduce((a, c) => a + (isNew(c, since) ? 1 : 0) + countNew(c, since), 0)
export const hasNew = (n, since) => isNew(n, since) || n.children.some((c) => hasNew(c, since))
