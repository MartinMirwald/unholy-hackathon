// The browser owns the WebRTC connection. The caller owns the microphone and recording.
// On site the model only listens and the browser speaks the questions. In the customer call (`speaks`)
// the model's own voice is played, and the app answers its tool calls through `send`.
export function realtimeVoice({ stream, language, visitId, extra = {}, speaks = false, onEvent, onClose, onSpeakerBlocked = () => {} }) {
  const peer = new RTCPeerConnection()
  const data = peer.createDataChannel('oai-events')
  const abort = new AbortController()
  const audio = speaks ? document.createElement('audio') : null
  if (audio) { audio.autoplay = true; audio.setAttribute('playsinline', ''); audio.hidden = true; document.body.append(audio) }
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
    window.removeEventListener('pagehide', pageHidden)
    hangUp(sessionId)
    data.close()
    peer.close()
    if (audio) { audio.srcObject = null; audio.remove() }
    onClose(reason)
  }
  const pageHidden = () => close('The visit page closed.')
  window.addEventListener('pagehide', pageHidden)

  if (audio) peer.addEventListener('track', event => {
    if (closed || event.track.kind !== 'audio') return
    audio.srcObject = event.streams[0] || new MediaStream([event.track])
    audio.play().catch(() => { if (!closed) onSpeakerBlocked() })
  })
  const send = event => {
    if (closed || data.readyState !== 'open') return false
    try { data.send(JSON.stringify(event)); return true } catch { return false }
  }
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

  async function connect() {
    connectTimer = setTimeout(() => close('Live voice took too long to connect.'), 30_000)
    try {
      const offer = await peer.createOffer()
      await peer.setLocalDescription(offer)
      const response = await fetch('/api/realtime/session', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(visitId ? { 'X-Visit-Id': visitId } : {}) },
        body: JSON.stringify({ sdp: peer.localDescription.sdp, language, ...extra }), signal: abort.signal,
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
  return { connect, close, send }
}
