export async function hangUpRealtimeCall({ callId, key, fetcher = fetch, delayMs = 2000 }) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetcher('https://api.openai.com/v1/realtime/calls/' + encodeURIComponent(callId) + '/hangup', {
        method: 'POST', headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(5000),
      })
      if (response.ok || response.status === 404) return true
      if (response.status >= 400 && response.status < 500 && response.status !== 429) return false
    } catch { /* Retry a transient transport failure; never expose credentials in diagnostics. */ }
    if (attempt < 2) await new Promise(resolve => setTimeout(resolve, delayMs * (attempt + 1)))
  }
  return false
}
