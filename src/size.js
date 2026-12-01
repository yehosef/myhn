// Headline size from the score, for the "Size by points" switch. Tune the numbers here.
//   score <= FLOOR  -> MIN_PX (normal size)
//   score >= CAP    -> MAX_PX (no bigger beyond this)
//   in between      -> follows log(score), so each doubling adds the same amount of size
export const SIZE = { MIN_PX: 15, MAX_PX: 30, FLOOR: 10, CAP: 500 }

export function titleSize(score) {
  const { MIN_PX, MAX_PX, FLOOR, CAP } = SIZE
  if (!score || score <= FLOOR) return MIN_PX
  const t = Math.min(1, (Math.log(score) - Math.log(FLOOR)) / (Math.log(CAP) - Math.log(FLOOR)))
  return Math.round((MIN_PX + t * (MAX_PX - MIN_PX)) * 10) / 10
}
