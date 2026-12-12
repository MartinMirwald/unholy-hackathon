// Simple in-memory limits, so anyone with the link cannot spend the owner's API budget.
// One token bucket per client address and kind; it refills continuously. Good enough for one server process.
// On a platform that runs several instances each instance keeps its own buckets.

/** A token bucket store: take(key) is true while the key has tokens left (capacity per windowMs). */
export function tokenBuckets({ capacity, windowMs, now = () => Date.now() }) {
  const buckets = new Map()
  const rate = capacity / windowMs
  return {
    take(key) {
      const time = now()
      const bucket = buckets.get(key) || { tokens: capacity, time }
      bucket.tokens = Math.min(capacity, bucket.tokens + (time - bucket.time) * rate)
      bucket.time = time
      const allowed = bucket.tokens >= 1
      if (allowed) bucket.tokens -= 1
      buckets.set(key, bucket)
      // Forget full buckets now and then, so the map cannot grow without bound.
      if (buckets.size > 5000) for (const [name, entry] of buckets) if (entry.tokens + (time - entry.time) * rate >= capacity) buckets.delete(name)
      return allowed
    },
    get size() { return buckets.size },
  }
}

/** The caller's address. Behind a known proxy (Vercel, Render, or TRUST_PROXY=1) the first X-Forwarded-For entry. */
export function clientAddress(request, trustProxy) {
  const forwarded = trustProxy ? String(request.headers['x-forwarded-for'] || '').split(',')[0].trim() : ''
  return (forwarded || request.socket?.remoteAddress || 'unknown').slice(0, 64)
}

export const positiveNumber = (value, fallback, max = Infinity) => { const number = Number(value); return Number.isFinite(number) && number > 0 ? Math.min(max, number) : fallback }
