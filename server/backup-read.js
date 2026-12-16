// An article's text from a hosted reading service, for pages Claude could not open itself (and for Medium,
// which refuses Claude): Diffbot first, then Firecrawl.
// A hosted service would happily read pages that this network's content filter blocks, so a link is
// only sent out after it has been opened from this machine without hitting the filter. A link that
// cannot be checked is not sent.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { publicHost } from './public-url.js'

const MIN_WORDS = 150 // less than this is a paywall notice, an empty shell or an error page
const MAX_CHARS = 60_000
const keyFile = (name) => join(homedir(), '.config/hn-reader', name)
const readKey = (name) => Bun.file(keyFile(name)).text().then((t) => t.trim(), () => '')

// Sites that sell their articles. Firecrawl can return the full paid text, so it is never asked for these.
const PAYWALLED = [
  'ft.com', 'wsj.com', 'nytimes.com', 'bloomberg.com', 'economist.com', 'washingtonpost.com',
  'theinformation.com', 'barrons.com', 'newyorker.com', 'theatlantic.com', 'businessinsider.com',
  'telegraph.co.uk', 'thetimes.com', 'thetimes.co.uk', 'haaretz.com', 'seekingalpha.com',
]
export const paywalled = (url) => {
  const host = new URL(url).hostname.toLowerCase().replace(/\.$/, '')
  return PAYWALLED.some((d) => host === d || host.endsWith(`.${d}`))
}

export const isMedium = (url) => {
  const host = new URL(url).hostname.toLowerCase().replace(/\.$/, '')
  return host === 'medium.com' || host.endsWith('.medium.com')
}
const wordCount = (text) => text.split(/\s+/).filter(Boolean).length
// Medium prints the reading time; far fewer words than that means only the top of the post came back.
const partOfPost = (text) => {
  const minutes = Number(text.match(/(\d+) min read/)?.[1])
  return wordCount(text) < (minutes ? minutes * 150 : 500)
}
const memberOnly = (text, link) => /member-only story/i.test(text) && !new URL(link).searchParams.has('sk') // sk: the author's free link

// One request with curl (it trusts the filter's certificate, as the rest of the system does), without
// following redirects, reading at most the headers and the first 64 KB.
async function firstResponse(url) {
  const proc = Bun.spawn(['curl', '-sS', '-i', '--compressed', '--globoff', '--proto', '=http,https', '-m', '15', '--', url], {
    stdin: 'ignore', stdout: 'pipe', stderr: 'ignore',
  })
  const chunks = []
  let size = 0
  for await (const c of proc.stdout) {
    chunks.push(c)
    size += c.length
    if (size > 65_536) break
  }
  proc.kill()
  const raw = Buffer.concat(chunks).toString('latin1')
  const cut = raw.indexOf('\r\n\r\n')
  const status = Number(raw.match(/^HTTP\/[\d.]+ (\d{3})/)?.[1])
  if (cut < 0 || !status) return null
  return { status, head: raw.slice(0, cut), body: raw.slice(cut + 4) }
}

/** { url } the link ends up at, or { why } it may not be sent out: the filter blocks it, or it cannot be checked. */
export async function openableUrl(link) {
  let url = link
  for (let hop = 0; hop < 6; hop++) {
    const host = await publicHost(url).catch(() => null)
    if (!host?.resolved) return { why: "the site didn't answer" }
    const r = await firstResponse(url)
    if (!r) return { why: "the site didn't answer" }
    if (/^rimon:/im.test(r.head) || (r.body.length < 3000 && /etrog|safepage/i.test(r.body))) return { why: 'your filter blocks the page' }
    const to = r.status >= 300 && r.status < 400 && r.head.match(/^location:\s*(\S+)/im)?.[1]
    if (!to) return { url }
    url = new URL(to, url).href
  }
  return { why: 'the link redirects too many times' }
}

// The free plan takes one request at a time and five a minute, so calls wait for their turn.
let diffbotFree = Promise.resolve()

async function diffbot(url) {
  const token = await readKey('diffbot-token')
  if (!token) throw new Error('no token')
  const turn = diffbotFree
  let release
  diffbotFree = new Promise((r) => (release = r))
  await turn
  try {
    const q = new URLSearchParams({ token, url, timeout: '30000' })
    const r = await fetch(`https://api.diffbot.com/v3/article?${q}`, { signal: AbortSignal.timeout(45_000) })
    const d = await r.json()
    if (!r.ok || d.error) throw new Error(`${r.status} ${d.error ?? ''}`)
    return d.objects?.[0]?.text ?? ''
  } catch (e) {
    // The token travels in the address, and an error message can quote the address.
    throw new Error(String(e?.message ?? e).replaceAll(token, '***'))
  } finally {
    setTimeout(release, 12_500)
  }
}

async function firecrawl(url) {
  if (paywalled(url)) return ''
  const key = await readKey('firecrawl-key') // optional: it also works without one
  const r = await fetch('https://api.firecrawl.dev/v2/scrape', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key && { Authorization: `Bearer ${key}` }) },
    body: JSON.stringify({ url, formats: ['markdown'], onlyMainContent: true }),
    signal: AbortSignal.timeout(60_000),
  })
  const d = await r.json()
  if (!r.ok || !d.success) throw new Error(`${r.status} ${d.error ?? ''}`)
  if (d.data?.metadata?.statusCode >= 400) return ''
  return d.data?.markdown ?? ''
}

const READERS = [['Diffbot', diffbot], ['Firecrawl', firecrawl]]

/** Yields { source, text } from each service that returns something article-sized, in order; a Medium post
 *  that Diffbot got only part of waits until Firecrawl has had its turn, and then comes with partial: true.
 *  note(line) is told about every service that gave nothing, and why. */
export async function* backupTexts(link, note = () => {}) {
  const { url, why } = await openableUrl(link)
  if (!url) return note(`Diffbot and Firecrawl not tried: ${why}`)
  if (paywalled(link) && paywalled(url)) return note('Diffbot and Firecrawl not tried: paywalled site')
  let part = null
  for (const [source, read] of READERS) {
    if (source === 'Firecrawl' && (paywalled(link) || paywalled(url))) {
      note('Firecrawl not tried: paywalled site')
      continue
    }
    if (source === 'Firecrawl' && part && memberOnly(part.text, link)) {
      note('Firecrawl not tried: member-only post')
      continue
    }
    let text = ''
    try {
      text = await read(url)
    } catch (e) {
      console.error(new Date().toISOString(), `${source} could not read`, url, e.message)
      note(`${source} gave an error`)
      continue
    }
    if (wordCount(text) < MIN_WORDS) {
      note(`${source} found no article text`)
    } else if (isMedium(link) && source === 'Firecrawl' && memberOnly(text, link)) {
      note('Firecrawl not used: member-only post')
    } else if (isMedium(link) && source === 'Diffbot' && partOfPost(text)) {
      note('Diffbot got only part of the post')
      part = { source, text: text.slice(0, MAX_CHARS), partial: true }
    } else if (part && wordCount(text) <= wordCount(part.text)) {
      note(`${source} got no more of it`)
    } else {
      yield { source, text: text.slice(0, MAX_CHARS) }
    }
  }
  if (part) yield part
}
