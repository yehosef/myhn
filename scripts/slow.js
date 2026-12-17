// Summary of the slow requests the server logged: bun run slow [hours, default 24]
const hours = Number(process.argv[2] || 24)
const file = Bun.file(`${process.env.HN_DATA_DIR || new URL('../data', import.meta.url).pathname}/slow-requests.jsonl`)
if (!(await file.exists())) {
  console.log('No slow requests logged yet.')
  process.exit()
}
const since = Date.now() - hours * 3_600_000
const rows = (await file.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => Date.parse(r.at) > since)
const routes = Map.groupBy(rows, (r) => `${r.method} ${r.path.replace(/\/\d+/g, '/:id')}`)
const at = (xs, q) => xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))]
console.log(`${rows.length} requests over 300 ms in the last ${hours} h\n`)
console.table(
  [...routes]
    .map(([route, rs]) => ({
      route, count: rs.length,
      'median ms': at(rs.map((r) => r.ms), 0.5), 'p95 ms': at(rs.map((r) => r.ms), 0.95),
      'waiting ms': at(rs.map((r) => r.waitMs), 0.5), 'query ms': at(rs.map((r) => r.queryMs), 0.5),
      'median load': at(rs.map((r) => r.load), 0.5),
    }))
    .sort((a, b) => b.count * b['median ms'] - a.count * a['median ms']),
)
