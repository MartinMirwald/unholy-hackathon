// Motion from the frozen design mock that needs a little script.

// Counter roll: when a progress number changes, the new value slides in one step up (or down) like a counter,
// instead of jumping. The element's text is always the new value, so tests and screen readers read the real
// number; the old value is only drawn by a pseudo-element (style.css .roll).
const lastNumbers = new Map()

export function rollNumbers(root, scope, reduced = matchMedia('(prefers-reduced-motion: reduce)').matches) {
  root.querySelectorAll('.stat b, .guide-stat b').forEach((element, index) => {
    const key = scope + ':' + index
    const text = element.firstChild
    const match = text?.nodeType === Node.TEXT_NODE ? /^\s*(\d+)/.exec(text.nodeValue) : null
    if (!match) { lastNumbers.delete(key); return }
    const now = Number(match[1])
    const before = lastNumbers.get(key)
    lastNumbers.set(key, now)
    if (before === undefined || before === now || reduced) return
    const rest = text.splitText(match[0].length)
    const roll = document.createElement('span')
    roll.className = 'roll ' + (now > before ? 'up' : 'down')
    const moving = roll.appendChild(document.createElement('span'))
    moving.dataset.from = before
    moving.textContent = match[0].trim()
    element.insertBefore(roll, rest)
    text.remove()
  })
}

// Title mask: on a new screen its big title rises out of a mask line. Not on redraws of the same screen, and not
// on a title that already animates itself (the guide's typed title).
let lastScreen = ''

export function revealTitle(root, screen) {
  if (screen === lastScreen) return
  lastScreen = screen
  const title = root.querySelector('h1')
  if (title && !title.querySelector('.typed, .faded')) title.classList.add('mask-in')
}
