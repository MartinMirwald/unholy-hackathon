import assert from 'node:assert/strict'
import test from 'node:test'

// customer.mjs registers a browser listener when it loads; give it a stand-in document.
globalThis.document ??= { addEventListener() {}, querySelector: () => null }
const { wordQueue, typePace, SPEECH } = await import('../public/customer.mjs')

const clock = () => { let time = 0; const now = () => time; now.go = ms => { time += ms }; return now }

test('streamed text is revealed one whole word at a time, at the given pace', () => {
  const now = clock()
  const queue = wordQueue({ now, msPerWord: 300 })
  queue.push('Hello the')
  // "the" may still grow ("there"): only words followed by a space are shown while text streams in.
  assert.equal(queue.tick().text, 'Hello')
  queue.push('re, how are you?')
  now.go(299); assert.equal(queue.tick().text, 'Hello')
  now.go(1); assert.equal(queue.tick().text, 'Hello there,')
  now.go(300); assert.equal(queue.tick().text, 'Hello there, how')
  now.go(300); const step = queue.tick()
  assert.equal(step.text, 'Hello there, how are'); assert.equal(step.done, false)
  queue.end('Hello there, how are you?')
  now.go(300); assert.deepEqual(queue.tick(), { text: 'Hello there, how are you?', done: true, words: 5 })
})

test('the reveal does not outrun speech: deltas that arrive all at once still come out at about speech pace', () => {
  const now = clock()
  const queue = wordQueue({ now, ...SPEECH })
  queue.push('one two three four five six seven eight nine ten ').end()
  queue.tick()
  now.go(1000)
  const words = queue.tick().words
  // 2.5 to 3.5 words a second, plus the first word at once.
  assert.ok(words >= 3 && words <= 4, 'words after one second: ' + words)
  now.go(10_000)
  assert.equal(queue.tick().done, true)
})

test('sentence ends and commas get a short breath', () => {
  const now = clock()
  const queue = wordQueue({ now, msPerWord: 100, pauseMs: 200 })
  queue.push('Hi. Now go').end()
  assert.equal(queue.tick().text, 'Hi.')
  now.go(100); assert.equal(queue.tick().text, 'Hi.')
  now.go(200); assert.equal(queue.tick().text, 'Hi. Now')
})

test('waiting for words does not save up time: after a gap the next words do not burst out', () => {
  const now = clock()
  const queue = wordQueue({ now, msPerWord: 300 })
  queue.push('Wait ')
  queue.tick()
  now.go(5000)
  queue.push('for it now ')
  assert.equal(queue.tick().text, 'Wait for')
  now.go(299); assert.equal(queue.tick().text, 'Wait for')
})

test('hurry catches up fast, flush shows all, reach follows a speech boundary', () => {
  const now = clock()
  const queue = wordQueue({ now, msPerWord: 400, catchUpMs: 20 })
  queue.push('a b c d e f g h').end()
  queue.tick()
  queue.hurry(); now.go(60)
  assert.equal(queue.tick().words, 4)
  const other = wordQueue({ now, msPerWord: 400 }).push('a b c d e').end()
  other.tick()
  other.reach(3); assert.equal(other.tick().text, 'a b c')
  other.flush(); assert.deepEqual(other.tick(), { text: 'a b c d e', done: true, words: 5 })
})

test('an interruption freezes what was shown; later text and the final transcript do not change it', () => {
  const now = clock()
  const queue = wordQueue({ now, msPerWord: 300 })
  queue.push('I will ask about your roof next. ')
  queue.tick(); now.go(600)
  assert.equal(queue.tick().text, 'I will ask')
  queue.stop()
  queue.push('More words ').end('I will ask about your roof next. More words.')
  now.go(5000)
  assert.deepEqual(queue.tick(), { text: 'I will ask', done: true, words: 3 })
})

test('the final transcript replaces the streamed text when they differ', () => {
  const now = clock()
  const queue = wordQueue({ now, instant: true })
  queue.push('Hallo  Herr Weber ')
  queue.end('Hallo Herr Weber!')
  assert.deepEqual(queue.tick(), { text: 'Hallo Herr Weber!', done: true, words: 3 })
})

test('a delay shows nothing first (the thinking dots), then the words', () => {
  const now = clock()
  const queue = wordQueue({ now, msPerWord: 30, delayMs: 300 }).push('Thanks. Next question?').end()
  assert.equal(queue.tick().text, '')
  now.go(300); assert.equal(queue.tick().text, 'Thanks.')
  now.go(60); assert.equal(queue.tick().done, true)
})

test('typewriter pace: about 34 ms a word, faster for long text, instant with reduced motion', () => {
  assert.equal(typePace('Thanks. How big should the system be?').msPerWord, 34)
  const long = Array.from({ length: 140 }, () => 'word').join(' ')
  assert.ok(typePace(long).msPerWord < 15)
  assert.deepEqual(typePace('anything', true), { instant: true })
  const now = clock()
  const queue = wordQueue({ now, ...typePace('x', true) }).push('All at once, please.').end()
  assert.deepEqual(queue.tick(), { text: 'All at once, please.', done: true, words: 4 })
})
