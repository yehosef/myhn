// Step between what is new on the open page: unseen rows and comments, and seen stories with new comments.
let last = null

/** dir: 1 = next one down, -1 = previous one up. */
export function jump(dir) {
  const els = [...document.querySelectorAll('main .unseen, main .has-new')]
  if (!els.length) return
  const line = (document.querySelector('.topbar')?.offsetHeight ?? 0) + 12 // where a target lands
  const at = els.indexOf(last)
  const box = at >= 0 ? last.getBoundingClientRect() : null
  let target
  // While the last target is still on screen, step from it: near the end of a page it cannot reach the top.
  if (box && box.bottom > line && box.top < window.innerHeight) target = els[at + dir]
  else if (dir > 0) target = els.find((e) => e.getBoundingClientRect().top > line + 4)
  else target = els.findLast((e) => e.getBoundingClientRect().top < line - 4)
  if (!target) return
  last?.classList.remove('jumped')
  target.classList.add('jumped')
  last = target
  window.scrollBy(0, target.getBoundingClientRect().top - line)
}
