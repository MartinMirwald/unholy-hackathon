// Scripted protocol fixture. No network, model or physical audio playback is exercised.
export function fakeRealtime() {
  const realtime = { sent: [], peers: 0, closed: 0, channel: null }
  window.__realtime = realtime
  class FakeChannel extends EventTarget {
    constructor() { super(); this.readyState = 'connecting' }
    send(text) { realtime.sent.push(JSON.parse(text)) }
    close() {
      if (this.readyState === 'closed') return
      this.readyState = 'closed'; this.dispatchEvent(new Event('close'))
    }
  }
  class FakePeer extends EventTarget {
    constructor() { super(); realtime.peers++; this.connectionState = 'new'; this.localDescription = null }
    createDataChannel() { realtime.channel = new FakeChannel(); return realtime.channel }
    addTrack() {}
    async createOffer() { return { type: 'offer', sdp: 'v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' } }
    async setLocalDescription(description) { this.localDescription = description }
    async setRemoteDescription() {
      this.connectionState = 'connected'; realtime.channel.readyState = 'open'; realtime.channel.dispatchEvent(new Event('open'))
    }
    close() { this.connectionState = 'closed'; realtime.closed++ }
  }
  window.RTCPeerConnection = FakePeer
  realtime.emit = event => realtime.channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(event) }))
  const speech = { current: null, spoken: [], cancelled: 0 }
  window.__speech = speech
  Object.defineProperty(window, 'speechSynthesis', { value: {
    speak(utterance) {
      speech.current = utterance
      speech.spoken.push(utterance.text)
      utterance.onstart?.()
    },
    cancel() {
      speech.current = null
      speech.cancelled++
    },
  } })
  speech.finish = () => {
    const utterance = speech.current
    speech.current = null
    utterance?.onend?.()
  }
}
