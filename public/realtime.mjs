// The browser owns the WebRTC connection. The caller owns the microphone and recording.
export function realtimeVoice({ stream, language, onEvent, onClose, onSpeakerBlocked }) {
  const peer = new RTCPeerConnection()
  const data = peer.createDataChannel('oai-events')
  const abort = new AbortController()
  const audio = document.createElement('audio')
  audio.autoplay = true
  audio.setAttribute('playsinline', '')
  audio.hidden = true
  document.body.append(audio)
  for (const track of stream.getAudioTracks()) peer.addTrack(track, stream)
  let closed = false
  let disconnectTimer
  let sessionTimer
  let connectTimer
  let sessionId

  function hangUp(id) {
    if (id) void fetch('/api/realtime/session/' + id + '/end', { method: 'POST', keepalive: true }).catch(() => {})
  }

  function close(reason) {
    if (closed) return
    closed = true
    clearTimeout(disconnectTimer)
    clearTimeout(sessionTimer)
    clearTimeout(connectTimer)
    abort.abort()
    hangUp(sessionId)
    data.close()
    peer.close()
    audio.srcObject = null
    audio.remove()
    onClose(reason)
  }

  async function play() {
    if (audio.srcObject) await audio.play()
  }

  peer.addEventListener('track', event => {
    if (closed || event.track.kind !== 'audio') return
    audio.srcObject = event.streams[0] || new MediaStream([event.track])
    play().catch(() => { if (!closed) onSpeakerBlocked() })
  })
  peer.addEventListener('connectionstatechange', () => {
    clearTimeout(disconnectTimer)
    if (peer.connectionState === 'failed') close('The live connection failed.')
    else if (peer.connectionState === 'disconnected') {
      disconnectTimer = setTimeout(() => close('The live connection was interrupted.'), 5000)
    }
  })
  data.addEventListener('close', () => close('The live connection ended.'))
  data.addEventListener('message', event => {
    if (closed) return
    try {
      const message = JSON.parse(event.data)
      if (message.type === 'session.created') clearTimeout(connectTimer)
      onEvent(message)
    } catch (error) {
      console.error('Realtime event could not be processed:', error.message)
    }
  })
  const send = event => {
    if (closed || data.readyState !== 'open') return false
    try { data.send(JSON.stringify(event)); return true } catch { return false }
  }

  async function connect() {
    connectTimer = setTimeout(() => close('Live voice took too long to connect.'), 30_000)
    try {
      const offer = await peer.createOffer()
      await peer.setLocalDescription(offer)
      const response = await fetch('/api/realtime/session', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sdp: peer.localDescription.sdp, language }), signal: abort.signal,
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Live voice could not connect.')
      if (closed) return hangUp(result.id)
      sessionId = result.id
      sessionTimer = setTimeout(() => close('The live voice time limit was reached.'), result.seconds * 1000)
      await peer.setRemoteDescription({ type: 'answer', sdp: result.sdp })
    } catch (error) {
      if (!closed) close(error.message)
    }
  }
  return { connect, close, send, play }
}

// Bound a single image so it fits normal WebRTC data channel message limits.
export function screenFrame(source) {
  const width = source.videoWidth || source.naturalWidth
  const height = source.videoHeight || source.naturalHeight
  if (!width || !height) return null
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 960 / Math.max(width, height))
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) return null
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  for (const quality of [.72, .53, .34]) {
    const image = canvas.toDataURL('image/jpeg', quality)
    if (image.length < 58_000) return image
  }
  canvas.width = Math.max(1, Math.round(canvas.width * .65))
  canvas.height = Math.max(1, Math.round(canvas.height * .65))
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const image = canvas.toDataURL('image/jpeg', .40)
  return image.length < 58_000 ? image : null
}
