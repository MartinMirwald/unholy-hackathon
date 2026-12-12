export const isAttachmentReference = value => typeof value === 'string' &&
  (/^asset:[a-f0-9]{64}$/.test(value) || /^asset-parts:[a-f0-9]{64}(?:,[a-f0-9]{64})*$/.test(value))

// Walk survey and customer snapshots to replace inline attachments with storage references.
export async function mapAttachments(value, transform) {
  if (typeof value === 'string' && (/^data:(?:image|audio|video)\//.test(value) || isAttachmentReference(value))) return transform(value)
  if (Array.isArray(value)) {
    const output = []
    for (const item of value) output.push(await mapAttachments(item, transform))
    return output
  }
  if (value && typeof value === 'object') {
    const entries = []
    for (const [key, item] of Object.entries(value)) entries.push([key, await mapAttachments(item, transform)])
    return Object.fromEntries(entries)
  }
  return value
}

export async function attachmentHash(data) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data)))].map(byte => byte.toString(16).padStart(2, '0')).join('')
}
