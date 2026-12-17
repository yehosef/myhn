// Where a slow request's time goes. db.js reports how long each query waited for its connection and how
// long it ran; a request over HN_SLOW_MS is written as one line to <data>/slow-requests.jsonl with the
// machine's load at that moment. Read it with `bun run slow`.
import { AsyncLocalStorage } from 'node:async_hooks'
import { appendFile } from 'node:fs'
import { loadavg, cpus } from 'node:os'

const store = new AsyncLocalStorage()
const SLOW_MS = Number(process.env.HN_SLOW_MS || 300)

/** Runs one query under `lock`, counting its wait and run time toward the request it belongs to. */
export async function timed(lock, sql, fn) {
  const req = store.getStore()
  if (!req) return lock.run(fn)
  const asked = performance.now()
  return lock.run(async (conn) => {
    const began = performance.now()
    try {
      return await fn(conn)
    } finally {
      const ran = performance.now() - began
      req.queries++
      req.wait += began - asked
      req.query += ran
      if (ran > req.slowest) Object.assign(req, { slowest: ran, sql })
    }
  })
}

export async function timeRequest(req, path, dir, handle) {
  const t = { queries: 0, wait: 0, query: 0, slowest: 0, sql: '' }
  const t0 = performance.now()
  try {
    return await store.run(t, handle)
  } finally {
    const ms = performance.now() - t0
    if (ms >= SLOW_MS) {
      const line = {
        at: new Date().toISOString(), method: req.method, path, ms: Math.round(ms),
        waitMs: Math.round(t.wait), queryMs: Math.round(t.query), queries: t.queries,
        slowestMs: Math.round(t.slowest), slowestSql: t.sql.replace(/\s+/g, ' ').trim().slice(0, 160),
        load: Math.round(loadavg()[0] * 10) / 10, cores: cpus().length,
      }
      appendFile(`${dir}/slow-requests.jsonl`, JSON.stringify(line) + '\n', () => {})
    }
  }
}
