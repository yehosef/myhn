// Headline color for the "Trend colors" switch. trend is -1 (sliding fast) .. 0 (steady) .. 1 (climbing fast).
const BASE = [34, 34, 34] // the normal headline color
const UP = [214, 40, 40] // red
const DOWN = [30, 100, 220] // blue

export function trendColor(trend) {
  if (!trend) return null
  const target = trend > 0 ? UP : DOWN
  const k = Math.min(1, Math.abs(trend))
  const c = BASE.map((b, i) => Math.round(b + (target[i] - b) * k))
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`
}
