// Screen selection stays local. Only an explicit send captures one still image.
export function screenShare(host, { request, saved }) {
  let stream, sending = false
  host.innerHTML = `<details class="panel"><summary>Visual copilot · screen or screenshot</summary><p class="muted">Preview locally, then send one selected frame with your question. Nothing streams to AI.</p><div class="dialog-actions"><button type="button" data-screen="select">Select window</button><button type="button" data-screen="leave">Leave screen share</button><label>Send screenshot<input type="file" accept="image/*" data-screen="file"></label></div><video muted autoplay playsinline hidden style="max-height:260px;width:100%"></video><label class="field">Question about this image<input data-screen="question" maxlength="1000" value="Are the required meter details readable? Describe a useful retake if needed."></label><button type="button" data-screen="send" disabled>Send frame and ask</button><p role="status"></p></details>`
  const video = host.querySelector('video'), sendButton = host.querySelector('[data-screen="send"]'), status = host.querySelector('[role="status"]')
  function close() {
    const previous = stream; stream = null
    previous?.getTracks().forEach(track => track.stop())
    video.srcObject = null; video.hidden = true; sendButton.disabled = true
  }
  async function frame(source, width, height) {
    const canvas = document.createElement('canvas'), scale = Math.min(1, 1600 / Math.max(width, height))
    canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale))
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', .85)
  }
  async function send(image) {
    if (sending) return
    const question = host.querySelector('[data-screen="question"]').value.trim()
    if (!question) throw new Error('Enter a question before sending.')
    sending = true; sendButton.disabled = true; status.textContent = 'Sending one image…'
    try {
      const result = await request('/api/survey/ask-image', { image, question })
      status.textContent = result.answer
      saved({ id: crypto.randomUUID(), capturedAt: new Date().toISOString(), image, question, answer: result.answer })
    } finally { sending = false; sendButton.disabled = !stream }
  }
  host.addEventListener('click', async event => {
    const action = event.target.dataset.screen
    try {
      if (action === 'leave') { close(); status.textContent = 'Screen capture released.' }
      if (action === 'select') {
        if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Use Send screenshot on this device.')
        close()
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
        for (const track of stream.getTracks()) track.addEventListener('ended', close, { once: true })
        video.srcObject = stream; video.hidden = false; await video.play()
        sendButton.disabled = false; status.textContent = 'Local preview only. Choose Send frame and ask when ready.'
      }
      if (action === 'send' && stream && !sending) {
        if (!video.videoWidth) throw new Error('Wait until the preview is ready.')
        await send(await frame(video, video.videoWidth, video.videoHeight))
      }
    } catch (error) { status.textContent = error.message }
  })
  host.querySelector('input[type="file"]').addEventListener('change', async event => {
    const file = event.target.files[0]; event.target.value = ''
    if (!file || sending) return
    const url = URL.createObjectURL(file)
    try {
      const image = new Image(); image.src = url; await image.decode()
      await send(await frame(image, image.naturalWidth, image.naturalHeight))
    } catch (error) { status.textContent = error.message }
    finally { URL.revokeObjectURL(url) }
  })
  window.addEventListener('pagehide', close)
  return { close }
}
