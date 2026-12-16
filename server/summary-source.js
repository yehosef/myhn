// How much of the article a summary is based on, judged from its TL;DR line:
// 'page' (the article itself), 'search' (a search on the title), or 'none' (nothing to go on).
// New summaries open with a fixed phrase; the other wordings are how older ones put it.
const COULD_NOT = new RegExp(
  [
    String.raw`(?:couldn.t|could not|unable to|can.t|cannot|wasn.t able to) (?:fetch|read|access|open|load|summarize) (?:the|this|that) (?:[\w-]+ )?(?:article|page|tweet|post|video|link|site)`,
    String.raw`couldn.t be (?:fetched|read|accessed|opened|loaded)`,
    String.raw`came back empty`,
    String.raw`(?:page itself|page|site) wouldn.t load`,
    String.raw`refused the fetch`,
    String.raw`relies on a web search result`,
  ].join('|'),
  'i',
)
const FROM_SEARCH = /from (?:a |web )?search|based on search|from search results|relies on|searched coverage/i
const NOTHING = /didn.t find|couldn.t find|or find|found no|find any|no summary|fetch the article\.?\s*$/i

export function readHow(summary) {
  const lines = summary.split('\n')
  const line = lines.find((l) => /^\s*TL;DR:/.test(l)) ?? lines[0]
  if (!COULD_NOT.test(line)) return 'page'
  if (FROM_SEARCH.test(line) && !/didn.t find/i.test(line)) return 'search'
  return NOTHING.test(line) ? 'none' : 'search'
}

export const rank = (source) => ({ none: 0, search: 1 })[source] ?? 2
