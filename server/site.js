// Where a story's link points, stored on the row so grouping by site is cheap.
//   domain  the host without "www." (what follow and mute match), e.g. github.com, en.wikipedia.org
//   site    the name HN shows beside the title, e.g. github.com/torvalds, wikipedia.org
// HN's API sends neither. The naming rules were read off HN's list pages and are an approximation.

// The first part of the path names the author.
const BY_PATH = new Set(['github.com', 'gitlab.com', 'twitter.com', 'medium.com'])
// Each subdomain is somebody else's site.
const SHARED = [
  'github.io', 'gitlab.io', 'substack.com', 'wordpress.com', 'blogspot.com', 'netlify.app', 'vercel.app',
  'pages.dev', 'workers.dev', 'fly.dev', 'web.app', 'firebaseapp.com', 'herokuapp.com', 'readthedocs.io',
  'neocities.org', 'tumblr.com', 'medium.com', 'bearblog.dev', 'eth.limo',
]
const KEPT_WHOLE = new Set(['blog.github.com', 'gist.github.com', 'blogs.microsoft.com'])
const COUNTRY_SECOND = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu']) // bbc.co.uk, nine.com.au

export const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

function shorten(host) {
  const labels = host.split('.')
  if (labels.length <= 2 || KEPT_WHOLE.has(host) || /^[\d.]+$/.test(host) || host.startsWith('[')) return host
  const shared = SHARED.find((s) => host.endsWith(`.${s}`))
  const country = labels.at(-1).length === 2 && COUNTRY_SECOND.has(labels.at(-2))
  const keep = shared ? shared.split('.').length + 1 : country ? 3 : 2
  return labels.slice(-keep).join('.')
}

export function siteOf(url) {
  const domain = url ? hostOf(url) : ''
  if (!domain) return { domain: null, site: null }
  const [first, second] = new URL(url).pathname.split('/').filter(Boolean)
  let owner = null
  if (BY_PATH.has(domain)) owner = first?.replace(/^@/, '')
  else if (domain === 'bsky.app' && first === 'profile') owner = second
  return { domain, site: owner ? `${domain}/${owner.toLowerCase()}` : shorten(domain) }
}
