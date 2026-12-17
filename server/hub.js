// Fan-out of server-sent events to connected browsers. Clients are node:http responses, which report how
// much is still waiting to be sent (Bun.serve does not, before Bun 1.4: oven-sh/bun#32469). A client that
// stops reading (a sleeping phone, a hung tab) would have everything meant for it held in memory, so it is
// cut off once that passes MAX_UNSENT. The browser reconnects by itself when it wakes up.
const MAX_UNSENT = Number(process.env.HN_LIVE_MAX_UNSENT || 1024 * 1024)
const clients = new Map() // response -> user

const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

function push(res, text) {
  if (res.destroyed || res.socket?.destroyed || res.writableLength > MAX_UNSENT) {
    clients.delete(res)
    res.socket?.destroy() // end() would wait for the unsent data to go out first
  } else res.write(text)
}

export const hub = {
  size: () => clients.size,
  send(event, data) {
    if (!clients.size) return
    const text = frame(event, data)
    for (const res of clients.keys()) push(res, text)
  },
  /** To one person's connections only. */
  sendTo(user, event, data) {
    const text = frame(event, data)
    for (const [res, who] of clients) if (who === user) push(res, text)
  },
  // `initial` is a list of [event, data] sent right after the connection opens.
  sse(res, user, initial = []) {
    if (res.destroyed) return
    clients.set(res, user)
    const gone = () => clients.delete(res)
    res.on('close', gone)
    res.socket?.once('close', gone) // when the browser leaves, Bun reports it here and not on the response
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.write('retry: 2000\n\n' + initial.map(([e, d]) => frame(e, d)).join(''))
  },
}

// Comment line every 5s keeps proxies and the browser from treating the stream as idle.
setInterval(() => {
  for (const res of clients.keys()) push(res, ': hb\n\n')
}, 5000)
