// An article's text from a hosted reading service, for pages Claude could not open itself:
// Diffbot first, then Firecrawl (Firecrawl first for tweets). Reddit answers neither, so a Reddit post is
// read from a public archive and, when it links somewhere, that link is read. A YouTube video is read
// as its transcript, which Firecrawl returns with the page.
// Whether a link opens from this machine plays no part: these services fetch from their own servers, so
// they are asked also for pages this network's content filter blocks and for sites that don't answer here.
// Only public web addresses are sent out.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { publicHost } from './public-url.js'

const MIN_WORDS = 150 // less than this is a paywall notice, an empty shell or an error page
const MIN_POST_WORDS = 20 // a tweet or a Reddit text post can be this short
const BOT_CHECK = /not for bots|confirm you.re not a bot/i
const MAX_CHARS = 60_000
const MAX_TRANSCRIPT_CHARS = 250_000 // a few hours of talking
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

const hostOf = (url) => new URL(url).hostname.toLowerCase().replace(/\.$/, '')
const on = (url, ...domains) => domains.some((d) => hostOf(url) === d || hostOf(url).endsWith(`.${d}`))
const isMedium = (url) => on(url, 'medium.com')
const isTweet = (url) => on(url, 'x.com', 'twitter.com')
const redditId = (url) => (on(url, 'reddit.com') ? new URL(url).pathname.match(/\/comments\/([a-z0-9]+)/i)?.[1] : null)
function youtubeId(url) {
  const u = new URL(url)
  const id = on(url, 'youtu.be') ? u.pathname.split('/')[1]
    : on(url, 'youtube.com') ? (u.pathname === '/watch' ? u.searchParams.get('v') : u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1])
    : null
  return /^[\w-]{11}$/.test(id ?? '') ? id : null
}
/** The name of a site Claude can never open itself, or null. Its links go to the services first. */
export function refusesClaude(url) {
  if (isMedium(url)) return 'Medium'
  if (isTweet(url)) return 'X'
  if (redditId(url)) return 'Reddit'
  if (youtubeId(url)) return 'YouTube'
  return null
}
const wordCount = (text) => text.split(/\s+/).filter(Boolean).length
// Medium prints the reading time; far fewer words than that means only the top of the post came back.
const partOfPost = (text) => {
  const minutes = Number(text.match(/(\d+) min read/)?.[1])
  return wordCount(text) < (minutes ? minutes * 150 : 500)
}
const memberOnly = (text, link) => /member-only story/i.test(text) && !new URL(link).searchParams.has('sk') // sk: the author's free link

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
  if (d.data?.metadata?.url && paywalled(d.data.metadata.url)) return '' // a short link that led to a paywalled site
  return d.data?.markdown ?? ''
}

// { title, text, link } of a Reddit post from the Arctic Shift archive, which Firecrawl can fetch.
async function redditPost(id, tries = 3) {
  const key = await readKey('firecrawl-key')
  const r = await fetch('https://api.firecrawl.dev/v2/scrape', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key && { Authorization: `Bearer ${key}` }) },
    body: JSON.stringify({ url: `https://arctic-shift.photon-reddit.com/api/posts/ids?ids=t3_${id}&fields=id,title,selftext,url`, formats: ['rawHtml'], maxAge: 0 }),
    signal: AbortSignal.timeout(60_000),
  })
  const d = await r.json()
  if (!r.ok || !d.success) throw new Error(`${r.status} ${d.error ?? ''}`)
  const raw = d.data?.rawHtml ?? ''
  const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  const answer = JSON.parse(json)
  if (answer.error) {
    // The archive answers "slow down" when asked too often.
    if (tries <= 1) throw new Error(answer.error)
    await Bun.sleep(8000)
    return redditPost(id, tries - 1)
  }
  const p = answer.data?.[0]
  if (!p) return null
  const text = p.selftext ?? ''
  const outside = (u) => /^https?:/.test(u ?? '') && !on(u, 'reddit.com', 'redd.it')
  const links = [p.url, ...(text.match(/https?:\/\/[^\s)\]]+/g) ?? [])]
  return { title: p.title ?? '', text, link: links.find(outside) ?? null }
}

async function* redditTexts(id, note) {
  let post = null
  try {
    post = await redditPost(id)
  } catch (e) {
    console.error(new Date().toISOString(), 'Reddit archive could not read', id, e.message)
    return note(rateLimited(e) ? 'Firecrawl is rate limited right now, so the Reddit post could not be read' : 'the Reddit archive gave an error')
  }
  if (!post) return note('the Reddit post was not in the archive')
  if (post.link && !redditId(post.link)) {
    note(`Reddit post links to ${hostOf(post.link).replace(/^www\./, '')}`)
    let found = false
    for await (const t of backupTexts(post.link, note)) {
      found = true
      yield t
    }
    if (found) return
  }
  if (wordCount(post.text) >= MIN_POST_WORDS) yield { source: 'Firecrawl', text: `${post.title}\n\n${post.text}`.slice(0, MAX_CHARS) }
  else note('the Reddit post has no text of its own')
}

async function* youtubeTexts(id, note) {
  let md = ''
  try {
    const key = await readKey('firecrawl-key')
    const r = await fetch('https://api.firecrawl.dev/v2/scrape', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key && { Authorization: `Bearer ${key}` }) },
      // A cached copy of the page comes back without the transcript.
      body: JSON.stringify({ url: `https://www.youtube.com/watch?v=${id}`, formats: ['markdown'], maxAge: 0 }),
      signal: AbortSignal.timeout(90_000),
    })
    const d = await r.json()
    if (!r.ok || !d.success) throw new Error(`${r.status} ${d.error ?? ''}`)
    md = d.data?.markdown ?? ''
  } catch (e) {
    console.error(new Date().toISOString(), 'Firecrawl could not read video', id, e.message)
    return note(rateLimited(e) ? 'Firecrawl is rate limited right now' : 'Firecrawl gave an error')
  }
  const at = md.search(/^## Transcript\s*$/m)
  const transcript = at < 0 ? '' : md.slice(at).replace(/^## Transcript/, '').trim()
  if (wordCount(transcript) < MIN_POST_WORDS) {
    return note(/This is a private video/.test(md) ? 'the video is private' : 'Firecrawl found no transcript for the video')
  }
  yield { source: 'Firecrawl', what: 'transcript', text: `YouTube video, with its transcript.\n\n${md}`.slice(0, MAX_TRANSCRIPT_CHARS) }
}

const rateLimited = (e) => /^429\b/.test(e.message)

const READERS = [['Diffbot', diffbot], ['Firecrawl', firecrawl]]

/** Yields { source, text } from each service that returns something article-sized, in order; a Medium post
 *  that Diffbot got only part of waits until Firecrawl has had its turn, and then comes with partial: true.
 *  note(line) is told about every service that gave nothing, and why. */
export async function* backupTexts(link, note = () => {}) {
  if (!(await publicHost(link).catch(() => null))) return note('Diffbot and Firecrawl not tried: not a public web address')
  if (paywalled(link)) return note('Diffbot and Firecrawl not tried: paywalled site')
  const reddit = redditId(link)
  if (reddit) return yield* redditTexts(reddit, note)
  const video = youtubeId(link)
  if (video) return yield* youtubeTexts(video, note)
  const tweet = isTweet(link)
  let part = null
  for (const [source, read] of tweet ? [...READERS].reverse() : READERS) {
    if (source === 'Firecrawl' && part && memberOnly(part.text, link)) {
      note('Firecrawl not tried: member-only post')
      continue
    }
    let text = ''
    try {
      text = await read(link)
    } catch (e) {
      console.error(new Date().toISOString(), `${source} could not read`, link, e.message)
      note(rateLimited(e) ? `${source} is rate limited right now` : `${source} gave an error`)
      continue
    }
    if (wordCount(text) < (tweet ? MIN_POST_WORDS : MIN_WORDS) || BOT_CHECK.test(text.slice(0, 600))) {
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
