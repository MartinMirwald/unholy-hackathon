// Keep full attachments on the device; cloud snapshots contain immutable content references.
export async function mapAttachments(value, transform) {
  if (typeof value === 'string' && (/^data:(?:image|audio|video)\//.test(value) || /^asset:[a-f0-9]{64}$/.test(value))) return transform(value)
  if (Array.isArray(value)) {
    const output = []
    for (const item of value) output.push(await mapAttachments(item, transform))
    return output
  }
  if (value && typeof value === 'object') {
    const output = {}
    for (const [key, item] of Object.entries(value)) output[key] = await mapAttachments(item, transform)
    return output
  }
  return value
}

export async function attachmentHash(data) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data)))].map(byte => byte.toString(16).padStart(2, '0')).join('')
}
