// How fast the reader answers, against the running server. Read-only: it only sends GET requests.
//   bun run bench [runs, default 10] [base url, default http://localhost:9001]
// "alone" times each request by itself. "during a page load" times small requests (what saving or opening
// the tag panel needs) while the big lists load at the same time, which is where queueing shows.
// Numbers depend on what else the computer is doing, so the load is printed with them.
import { loadavg, cpus } from 'node:os'
const runs = Number(process.argv[2] || 10)
const base = process.argv[3] || 'http://localhost:9001'
const time = async (path) => {
  const t0 = performance.now()
  const res = await fetch(base + path)
  if (!res.ok) throw new Error(`${res.status} ${path}`)
  await res.arrayBuffer()
  return performance.now() - t0
}
const ids = await (await fetch(base + '/api/saved')).json()
const id = ids.saved[0] ?? ids.later[0]
const big = { 'Top list': '/api/feed/top', 'Read later list': '/api/feed/later', 'Saved list': '/api/feed/saved' }
const small = { 'Which items are saved': '/api/saved', ...(id ? { 'Tag panel': `/api/mine/${id}` } : {}) }
const out = new Map()
const note = (name, ms) => out.set(name, [...(out.get(name) ?? []), ms])
for (let i = 0; i < runs; i++) {
  for (const [name, path] of Object.entries({ ...big, ...small })) note(`${name}, alone`, await time(path))
  const loading = Object.values(big).map(time)
  await Bun.sleep(30)
  await Promise.all(Object.entries(small).map(async ([name, path]) => note(`${name}, during a page load`, await time(path))))
  await Promise.all(loading)
  await Bun.sleep(300)
}
const at = (xs, q) => Math.round(xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))])
console.table([...out].map(([request, xs]) => ({ request, 'median ms': at(xs, 0.5), 'p95 ms': at(xs, 0.95) })))
const load = loadavg()[0]
console.log(`${runs} runs. Load ${load.toFixed(1)} on ${cpus().length} cores${load > cpus().length ? ': the computer is overloaded, so compare these only with runs made now' : ''}.`)
