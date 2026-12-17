// Small wording and link helpers.
export const plural = (n, word, many = `${word}s`) => `${(n ?? 0).toLocaleString()} ${n === 1 ? word : many}`

export const setTitle = (page) => (document.title = page ? `${page} · HN Reader` : 'HN Reader')

const HN_LISTS = { '/': '/top', '/news': '/top', '/newest': '/new', '/best': '/best', '/ask': '/ask', '/show': '/show', '/jobs': '/jobs' }

/** The reader's own address for a link to a Hacker News story, comment, member or list, or null. */
export function localHref(href) {
  let url
  try {
    url = new URL(href, 'https://news.ycombinator.com/')
  } catch {
    return null
  }
  if (url.hostname !== 'news.ycombinator.com' || !['http:', 'https:'].includes(url.protocol)) return null
  const id = url.searchParams.get('id')
  if (url.pathname === '/item') return /^\d+$/.test(id ?? '') ? `/item/${id}` : null
  if (url.pathname === '/user') return id ? `/user/${encodeURIComponent(id)}` : null
  return url.search ? null : (HN_LISTS[url.pathname] ?? null)
}

/** HN's own text (comments, story and profile text) with its links to HN pointing into the reader. The link text is untouched. */
export function localLinks(html) {
  if (!html?.includes('<a')) return html
  const t = document.createElement('template')
  t.innerHTML = html
  for (const a of t.content.querySelectorAll('a[href]')) {
    const local = localHref(a.getAttribute('href'))
    if (!local) continue
    a.setAttribute('href', local)
    a.setAttribute('data-local', '')
  }
  return t.innerHTML
}

/**
 * Click handler for HN's own text (comments, story and profile text): links to HN stories and members
 * stay in the reader, everything else opens in a new tab. Modified clicks keep the browser's behaviour.
 */
export function textLink(event, router) {
  const a = event.target.closest?.('a[href]')
  if (!a || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  if (a.hasAttribute('data-local')) return router.push(a.getAttribute('href'))
  let url
  try {
    url = new URL(a.getAttribute('href'), 'https://news.ycombinator.com/')
  } catch {
    return
  }
  if (!['http:', 'https:'].includes(url.protocol)) return
  window.open(url.href, '_blank', 'noopener')
}
