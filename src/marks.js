// Stories a list showed as not covered by the seen mark (posted before it, but not in that list then).
// Their pages must not dim comments by the mark either. Kept for the browser tab, so a reload agrees.
const KEY = 'hn-reader.not-covered'
const notCovered = new Map(JSON.parse(sessionStorage.getItem(KEY) || '[]')) // story id -> the mark it was judged by

export function noteMarks(stories, mark) {
  if (!mark) return
  for (const s of stories) {
    if (!s.byMark && s.time <= mark) notCovered.set(s.id, mark)
    else notCovered.delete(s.id)
  }
  sessionStorage.setItem(KEY, JSON.stringify([...notCovered].slice(-2000)))
}

export const markCovers = (id, mark) => notCovered.get(id) !== mark
