// Fan-out of server-sent events to connected browsers.
const enc = new TextEncoder()
const clients = new Set()

const frame = (event, data) => enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)

function push(chunk) {
  for (const c of clients) {
    try {
      c.enqueue(chunk)
    } catch {
      clients.delete(c)
    }
  }
}

export const hub = {
  size: () => clients.size,
  send(event, data) {
    if (clients.size) push(frame(event, data))
  },
  // `initial` is a list of [event, data] sent right after the connection opens.
  sse(initial = []) {
    let ctrl
    const stream = new ReadableStream({
      start(c) {
        ctrl = c
        clients.add(c)
        c.enqueue(enc.encode('retry: 2000\n\n'))
        for (const [e, d] of initial) c.enqueue(frame(e, d))
      },
      cancel() {
        clients.delete(ctrl)
      },
    })
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    })
  },
}

// Comment line every 5s keeps proxies and the browser from treating the stream as idle.
setInterval(() => push(enc.encode(': hb\n\n')), 5000)
