import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const [input, output] = process.argv.slice(2)
if (!input || !output) throw new Error('Usage: node scripts/render-demo.mjs <chapter-directory> <output.mp4>')
const directory = resolve(input)
const chapters = JSON.parse(readFileSync(join(directory, 'chapters.json'), 'utf8'))
if (chapters.reduce((sum, chapter) => sum + chapter.seconds, 0) !== 120) {
  throw new Error('The chapter plan must be exactly 120 seconds.')
}

const voice = { Narrator: ['Samantha', '160'], Consultant: ['Daniel', '154'], Homeowner: ['Karen', '148'], Copilot: ['Moira', '154'] }
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' })
const ffmpeg = args => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args])
const probe = path => JSON.parse(run('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path]))

const segments = chapters.map((chapter, index) => {
  let time = .55
  const tracks = chapter.lines.map(([actor, line], lineIndex) => {
    const [name, rate] = voice[actor]
    const file = join(directory, 'voice-' + index + '-' + lineIndex + '.aiff')
    run('say', ['-v', name, '-r', rate, '-o', file, line])
    const offset = Math.round(time * 1000)
    const seconds = Number(probe(file).format.duration)
    if (!Number.isFinite(seconds) || seconds < .3) throw new Error('Missing voice audio for ' + actor)
    time += seconds + .45
    return { file, offset }
  })
  if (time > chapter.seconds) throw new Error('Voice lines exceed the time for ' + chapter.title)
  const path = join(directory, 'clip-' + index + '.mp4')
  const delayed = tracks.map(({ offset }, i) => '[' + (i + 1) + ':a]aresample=48000,adelay=' + offset + ':all=1[a' + i + ']')
  const channels = tracks.map((_, i) => '[a' + i + ']').join('')
  ffmpeg(['-loop', '1', '-framerate', '24', '-i', chapter.frame,
    ...tracks.flatMap(({ file }) => ['-i', file]),
    '-filter_complex', delayed.join(';') + ';' + channels + 'amix=inputs=' + tracks.length + ':normalize=0,apad[audio]',
    '-map', '0:v', '-map', '[audio]', '-t', String(chapter.seconds),
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-ar', '48000', path])
  return path
})
ffmpeg([...segments.flatMap(path => ['-i', path]),
  '-filter_complex', segments.map((_, i) => '[' + i + ':v][' + i + ':a]').join('') + 'concat=n=' + segments.length + ':v=1:a=1[v][a]',
  '-map', '[v]', '-map', '[a]', '-t', '120', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-movflags', '+faststart', output])
const result = probe(output)
if (!result.streams.some(stream => stream.codec_type === 'video') ||
    !result.streams.some(stream => stream.codec_type === 'audio') ||
    Math.abs(Number(result.format.duration) - 120) > .1) {
  throw new Error('Expected a two-minute MP4 with both video and audio.')
}
console.log(output + ' · ' + result.format.duration + ' seconds · video and audio verified')
