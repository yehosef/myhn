// Small wording and link helpers.
export const plural = (n, word, many = `${word}s`) => `${(n ?? 0).toLocaleString()} ${n === 1 ? word : many}`

export const setTitle = (page) => (document.title = page ? `${page} · HN Reader` : 'HN Reader')

/**
 * Click handler for HN's own text (comments, story and profile text): links to HN stories and members
 * stay in the reader, everything else opens in a new tab. Modified clicks keep the browser's behaviour.
 */
export function textLink(event, router) {
  const a = event.target.closest?.('a[href]')
  if (!a || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  let url
  try {
    url = new URL(a.getAttribute('href'), 'https://news.ycombinator.com/')
  } catch {
    return
  }
  if (!['http:', 'https:'].includes(url.protocol)) return
  const id = url.searchParams.get('id')
  if (url.hostname === 'news.ycombinator.com' && url.pathname === '/item' && /^\d+$/.test(id ?? '')) router.push(`/item/${id}`)
  else if (url.hostname === 'news.ycombinator.com' && url.pathname === '/user' && id) router.push(`/user/${encodeURIComponent(id)}`)
  else window.open(url.href, '_blank', 'noopener')
}
