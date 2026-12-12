import { createHash } from 'node:crypto'
import { assertSurvey, departureIssues } from './public/survey-model.mjs'

const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(value)
const image = value => typeof value === 'string' && /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(value) && value.length <= 3_500_000
const error = (message, status = 400) => Object.assign(new Error(message), { status })

export function surveyRoutes({ store, ai, visionAvailable, production = false, readBody, send }) {
  const body = async (request, limit = 28_000_000) => JSON.parse((await readBody(request, limit)).toString('utf8'))
  return {
    async handle(request, response, path) {
      if (path === '/api/survey/config' && request.method === 'GET') {
        send(response, { visionAvailable, storage: store.mode, configured: !production || store.mode === 'supabase' }); return true
      }
      if (!path.startsWith('/api/survey/')) return false
      response.setHeader('Cache-Control', 'no-store')
      if (path === '/api/survey/visits' && request.method === 'GET') {
        if (production && store.mode !== 'supabase') throw error('Configure Supabase before listing visits.', 503)
        send(response, { visits: await store.list() }); return true
      }
      const asset = path.match(/^\/api\/survey\/assets\/([a-f0-9]{64})$/)
      if (asset) {
        if (production && store.mode !== 'supabase') throw error('Configure Supabase before uploading attachments.', 503)
        if (request.method === 'GET') {
          const result = await store.readAsset(asset[1])
          if (!result) throw error('This attachment is missing. Keep your local backup and retry the upload.', 404)
          send(response, result); return true
        }
        if (request.method === 'PUT') {
          const { data } = await body(request)
          if (typeof data !== 'string' || data.length > 27_000_000 || !/^data:(?:image\/(?:jpeg|png|webp)|(?:audio|video)\/[a-z0-9.+-]+)(?:;codecs=[a-z0-9., -]+)?;base64,[a-zA-Z0-9+/=]+$/i.test(data) || createHash('sha256').update(data).digest('hex') !== asset[1]) throw error('Attachment type, size or content hash is invalid.')
          await store.saveAsset(asset[1], data)
          send(response, { stored: true }); return true
        }
      }
      if (path === '/api/survey/inspect' && request.method === 'POST') {
        if (!visionAvailable) throw error('Configure a vision API key on the server. Photos remain saved and pending.', 503)
        const data = await body(request, 4_000_000)
        if (!image(data.image) || !['meter', 'cabinet'].includes(data.kind)) throw error('Choose a cabinet or meter image.')
        send(response, await ai.inspect(data.image, data.kind)); return true
      }
      if (path === '/api/survey/plan' && request.method === 'POST') {
        if (!visionAvailable) throw error('Plan recognition needs a vision API key. You can still draw rooms manually.', 503)
        const data = await body(request, 4_000_000)
        if (!image(data.image)) throw error('Choose a JPEG, PNG or WebP plan image.')
        send(response, await ai.plan(data.image)); return true
      }
      const match = path.match(/^\/api\/survey\/visits\/([a-zA-Z0-9-]{1,64})$/)
      if (!match) return false
      if (production && store.mode !== 'supabase') throw error('Configure Supabase before syncing. The deployment filesystem is temporary; your local work is kept.', 503)
      const id = match[1]
      if (request.method === 'GET') {
        const record = await store.read(id)
        if (!record) throw error('This survey has not been synced, or the visit id is incorrect.', 404)
        send(response, record); return true
      }
      if (request.method === 'PUT') {
        const data = await body(request)
        if (!Number.isSafeInteger(data.expectedVersion) || data.expectedVersion < 0 || !identifier(data.saveId)) throw error('A version and save id are required.')
        const document = assertSurvey(data.document)
        if (document.id !== id) throw error('Survey id does not match the document.')
        if (document.completedAt && departureIssues(document).length) throw error('Complete the outstanding checks first.')
        const result = await store.save(id, document, data.expectedVersion, data.saveId)
        send(response, result, 'application/json', result.conflict ? 409 : 200); return true
      }
      return false
    },
  }
}
