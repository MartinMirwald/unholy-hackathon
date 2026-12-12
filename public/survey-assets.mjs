export const isAttachmentReference = value => typeof value === 'string' &&
  (/^asset:[a-f0-9]{64}$/.test(value) || /^asset-parts:[a-f0-9]{64}(?:,[a-f0-9]{64})*$/.test(value))

export const isAudioData = value => typeof value === 'string' &&
  /^data:(?:audio|video)\/[a-z0-9.+-]+(?:;[ \t]*codecs[ \t]*=[ \t]*(?:"[a-z0-9., _-]+"|[a-z0-9., _-]+))?;base64,[a-z0-9+/]+={0,2}$/i.test(value)

export const isAttachmentData = value => typeof value === 'string' &&
  (/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+={0,2}$/i.test(value) || isAudioData(value))

export const attachmentPayloadOffset = value => {
  const marker = ';base64,'
  const index = value.toLowerCase().indexOf(marker)
  return index < 0 ? -1 : index + marker.length
}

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
