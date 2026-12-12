// Slide to start: drag the round knob to the right to begin (her Home). The knob is also a button, so Enter or a click starts it.
// When the slide is complete it presses a real [data-action] button, so the app's one click handler does the work.
export function wireSlides(root) {
  for (const slide of root.querySelectorAll('.slide:not([data-wired])')) {
    slide.dataset.wired = '1'
    const knob = slide.querySelector('.knob')
    const bars = [...slide.querySelectorAll('.sw b')]
    let start = null, room = 0, part = 0, done = false
    const set = value => { part = value; knob.style.transform = 'translateX(' + value * room + 'px)'; bars.forEach((bar, index) => bar.classList.toggle('lit', index / bars.length < value)) }
    const finish = () => {
      if (done) return
      done = true
      room = slide.offsetWidth - knob.offsetWidth - 8
      knob.style.transition = 'transform .2s cubic-bezier(.23,1,.32,1)'
      set(1)
      slide.classList.add('go')
      setTimeout(() => {
        const press = document.createElement('button')
        press.dataset.action = slide.dataset.slideAction
        if (slide.dataset.id) press.dataset.id = slide.dataset.id
        press.hidden = true
        document.body.append(press)
        press.click()
        press.remove()
      }, 380)
    }
    const scale = () => slide.getBoundingClientRect().width / slide.offsetWidth || 1
    knob.addEventListener('pointerdown', event => {
      if (done) return
      start = event.clientX
      room = slide.offsetWidth - knob.offsetWidth - 8
      knob.style.transition = ''
      try { knob.setPointerCapture(event.pointerId) } catch {}
      slide.classList.add('drag')
    })
    knob.addEventListener('pointermove', event => { if (start !== null) set(Math.max(0, Math.min(1, (event.clientX - start) / scale() / room))) })
    const release = () => {
      if (start === null) return
      start = null
      slide.classList.remove('drag')
      if (part > .85) finish()
      else { knob.style.transition = 'transform .3s cubic-bezier(.23,1,.32,1)'; set(0) }
    }
    knob.addEventListener('pointerup', release)
    knob.addEventListener('pointercancel', release)
    knob.addEventListener('click', event => { if (event.detail === 0) finish() })
  }
}
