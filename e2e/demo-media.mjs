import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const meterSerial = 'DEMO-001'
export const meterReading = '48312.7'

export async function meterImage(page, glare) {
  return page.evaluate(({ glare, serial, reading }) => {
    const canvas = document.createElement('canvas')
    canvas.width = 980
    canvas.height = 550
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#24303b'
    ctx.fillRect(0, 0, 980, 550)
    ctx.fillStyle = '#e0e3e5'
    ctx.fillRect(62, 32, 856, 486)
    ctx.fillStyle = '#c4cace'
    ctx.fillRect(96, 86, 788, 245)
    ctx.fillStyle = '#233528'
    ctx.fillRect(122, 112, 736, 195)
    ctx.fillStyle = '#c9e7ad'
    ctx.font = 'bold 44px monospace'
    ctx.fillText('1.8.0', 159, 175)
    ctx.font = 'bold 81px monospace'
    ctx.fillText(reading, 158, 268)
    ctx.font = '32px monospace'
    ctx.fillText('kWh', 660, 267)
    if (glare) {
      const reflection = ctx.createLinearGradient(310, 120, 685, 345)
      reflection.addColorStop(0, '#ffffff00')
      reflection.addColorStop(.32, '#fffffff5')
      reflection.addColorStop(.7, '#ffffff')
      reflection.addColorStop(1, '#ffffff00')
      ctx.fillStyle = reflection
      ctx.fillRect(125, 114, 730, 191)
    }
    ctx.fillStyle = '#152b40'
    ctx.font = 'bold 48px monospace'
    ctx.fillText('SERIAL  ' + serial, 150, 403)
    ctx.font = '27px system-ui'
    ctx.fillText('Fictional electricity meter · demonstration', 150, 465)
    return canvas.toDataURL('image/jpeg', .94)
  }, { glare, serial: meterSerial, reading: meterReading })
}

export const imageHash = data => createHash('sha256').update(data).digest('hex')

export function chapters(page, directory) {
  const entries = []
  return {
    async add(seconds, title, lines, focus, compare) {
      if (!directory) return
      await mkdir(directory, { recursive: true })
      if (focus) await focus.evaluate(element => element.scrollIntoView({ block: 'center' }))
      await page.evaluate(({ title, lines, compare }) => {
        document.querySelector('#demo-caption')?.remove()
        const caption = document.createElement('aside')
        caption.id = 'demo-caption'
        caption.style.cssText = 'position:fixed;inset:auto 0 0;z-index:2147483647;background:#17233b;color:white;padding:15px 25px;font:17px/1.32 system-ui;pointer-events:none'
        const label = document.createElement('small')
        label.textContent = 'FIELD ATLAS • FICTIONAL VISIT • SIMULATED VOICE AND VISION'
        label.style.cssText = 'display:block;color:#aaccff;letter-spacing:.05em'
        const heading = document.createElement('b')
        heading.textContent = title
        heading.style.cssText = 'display:block;font-size:22px;margin:4px 0'
        caption.append(label, heading)
        for (const [actor, line] of lines) {
          const subtitle = document.createElement('div')
          subtitle.textContent = actor + ' — ' + line
          caption.append(subtitle)
        }
        if (compare) {
          const strip = document.createElement('div')
          strip.style.cssText = 'display:flex;gap:12px;margin-top:10px'
          for (const [index, url] of compare.entries()) {
            const figure = document.createElement('figure')
            figure.style.cssText = 'margin:0;flex:1;min-width:0'
            const image = document.createElement('img')
            image.src = url
            image.style.cssText = 'width:100%;height:158px;object-fit:contain;background:#24303b'
            const label = document.createElement('figcaption')
            label.textContent = index ? 'Retake · register, reading and serial visible' : 'First photo · glare covers the reading'
            figure.append(image, label)
            strip.append(figure)
          }
          caption.append(strip)
        }
        document.body.append(caption)
      }, { title, lines, compare })
      await page.evaluate(() => Promise.all([...document.querySelectorAll('#demo-caption img')].map(image => image.decode())))
      const frame = join(directory, 'chapter-' + (entries.length + 1) + '.png')
      await page.screenshot({ path: frame, animations: 'disabled' })
      entries.push({ seconds, title, lines, frame })
    },
    async save() {
      if (directory) await writeFile(join(directory, 'chapters.json'), JSON.stringify(entries, null, 2))
    },
  }
}
