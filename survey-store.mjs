import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

export function localSurveyStore(directory) {
  const locks = new Map()
  const read = async id => {
    try { return JSON.parse(await readFile(join(directory, id + '.json'), 'utf8')) }
    catch (error) { if (error.code === 'ENOENT') return null; throw error }
  }
  return {
    mode: 'local',
    read,
    async list() {
      let names
      try { names = await readdir(directory) } catch (error) { if (error.code === 'ENOENT') return []; throw error }
      const rows = await Promise.all(names.filter(name => /^[a-zA-Z0-9-]+\.json$/.test(name)).slice(0,100).map(name => read(name.slice(0,-5))))
      return rows.filter(Boolean).map(row => ({ id: row.document.id, name: row.document.name, version: row.version }))
    },
    async readAsset(hash) {
      try { return JSON.parse(await readFile(join(directory, 'assets', hash + '.json'), 'utf8')) }
      catch (error) { if (error.code === 'ENOENT') return null; throw error }
    },
    async saveAsset(hash, data) {
      const folder = join(directory, 'assets')
      await mkdir(folder, { recursive: true })
      const temp = join(folder, hash + '.' + randomUUID() + '.tmp')
      await writeFile(temp, JSON.stringify({ data }), { mode: 0o600 })
      await rename(temp, join(folder, hash + '.json'))
    },
    async save(id, document, expectedVersion, saveId) {
      const previous = locks.get(id) || Promise.resolve()
      const operation = previous.catch(() => {}).then(async () => {
        const current = await read(id)
        if (current?.saveId === saveId) return JSON.stringify(current.document) === JSON.stringify(document)
          ? { version: current.version } : { conflict: true, version: current.version }
        if ((current?.version || 0) !== expectedVersion) return { conflict: true, version: current?.version || 0 }
        const record = { version: expectedVersion + 1, saveId, document }
        await mkdir(directory, { recursive: true })
        const temp = join(directory, id + '.' + saveId + '.tmp')
        await writeFile(temp, JSON.stringify(record), { mode: 0o600 })
        await rename(temp, join(directory, id + '.json'))
        return { version: record.version }
      })
      locks.set(id, operation)
      try { return await operation } finally { if (locks.get(id) === operation) locks.delete(id) }
    },
  }
}

export function supabaseSurveyStore({ url, key, bucket = 'survey-snapshots', fetcher = fetch }) {
  const base = url.replace(/\/$/, '')
  const headers = { apikey: key, ...(key.startsWith('sb_secret_') ? {} : { Authorization: 'Bearer ' + key }) }
  const checked = async (path, options = {}) => {
    const response = await fetcher(base + path, { ...options, headers: { ...headers, ...options.headers }, signal: AbortSignal.timeout(30000) })
    if (!response.ok) throw Object.assign(new Error('Cloud storage request failed (HTTP ' + response.status + '). Check the server configuration and retry.'), { status: 502 })
    return response
  }
  return {
    mode: 'supabase',
    async list() { return (await checked('/rest/v1/survey_visits?select=id,name,version&order=updated_at.desc&limit=100')).json() },
    async readAsset(hash) {
      return (await checked('/storage/v1/object/authenticated/' + bucket + '/assets/' + hash + '.json')).json()
    },
    async saveAsset(hash, data) {
      await checked('/storage/v1/object/' + bucket + '/assets/' + hash + '.json', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-upsert': 'true' }, body: JSON.stringify({ data }) })
    },
    async read(id) {
      const rows = await (await checked('/rest/v1/survey_visits?id=eq.' + id + '&select=version,save_id,object_path')).json()
      if (!rows.length) return null
      const row = rows[0]
      const document = await (await checked('/storage/v1/object/authenticated/' + bucket + '/' + row.object_path)).json()
      return { version: row.version, saveId: row.save_id, document }
    },
    async save(id, document, expectedVersion, saveId) {
      const contents = JSON.stringify(document)
      const hash = createHash('sha256').update(contents).digest('hex')
      const path = id + '/' + saveId + '-' + hash + '.json'
      // Immutable snapshots make interrupted uploads harmless. The RPC atomically publishes one pointer.
      await checked('/storage/v1/object/' + bucket + '/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-upsert': 'true' }, body: contents })
      return (await checked('/rest/v1/rpc/save_survey', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_id: id, p_expected: expectedVersion, p_save_id: saveId, p_path: path, p_name: document.name }) })).json()
    },
  }
}
