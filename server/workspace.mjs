import { api, checkFiles, download, render, digest, promptZoo } from './zoo.mjs'
import { readFile, readdir, writeFile, mkdir, rename } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { serialize, deserialize } from 'node:v8'
import { zipSync } from 'fflate'

export const samples = [
  { id: 'planetary-gearset', title: 'Helical Planetary Gearset' },
  { id: 'multi-axis-robot', title: 'Robot Arm' },
  { id: 'axial-fan', title: 'PC Fan' },
].map((p) => ({ ...p, source: 'sample', entry: 'main.kcl' }))
const location = resolve(
  import.meta.dirname,
  '..',
  process.env.RETROCAD_DATA ||
    process.env.KITTYCAD_RETRO_DATA ||
    process.env.PHOSPHOR_DATA ||
    '.local',
)
const summary = ({ id, title, source, entry, updated, edited }) => ({
  id,
  title,
  source,
  entry,
  updated,
  edited,
})
export function view(p) {
  return {
    ...summary(p),
    messages: p.messages,
    hasModel: !!p.glb,
    undo: p.revisions.length > 0,
    version: p.version,
  }
}

export class Workspace {
  constructor(account) {
    this.dir = join(location, digest(account))
    this.cache = new Map()
    this.drafts = new Map()
    this.titles = new Map()
    this.locks = new Set()
  }
  async init() {
    await mkdir(this.dir, { recursive: true, mode: 0o700 })
    for (const file of await readdir(this.dir)) {
      if (file.endsWith('.title')) {
        const { id, title } = JSON.parse(await readFile(join(this.dir, file), 'utf8'))
        this.titles.set(id, title)
        continue
      }
      if (!file.endsWith('.json')) continue
      const info = JSON.parse(await readFile(join(this.dir, file), 'utf8'))
      this.drafts.set(info.id, info)
    }
    for (const [id, draft] of this.drafts) this.drafts.set(id, this.named(draft))
    return this
  }
  named(project) {
    const title = this.titles.get(project.id)
    return title ? { ...project, title } : project
  }
  // Titles are account-local metadata. Renaming a cloud project must not
  // download it or turn its current version into a permanent local draft.
  async renameProject(id, name, session) {
    const title = typeof name === 'string' ? name.trim() : ''
    if (!title || title.length > 96 || /[\r\n]/.test(title))
      throw Error('Use a project name of 1 to 96 characters on one line.')
    if (!this.drafts.has(id) && !session.catalog.has(id) && !samples.some((p) => p.id === id))
      throw Error('Select a project to rename.')
    if (this.locks.has(id)) throw Error('This project is busy. Try again when it finishes.')
    this.locks.add(id)
    try {
      const file = join(this.dir, digest(id) + '.title')
      await writeFile(file + '.tmp', JSON.stringify({ id, title }), { mode: 0o600 })
      await rename(file + '.tmp', file)
      this.titles.set(id, title)
      const draft = this.drafts.get(id)
      const cached = this.cache.get(id)
      if (draft) draft.title = title
      if (cached) cached.title = title
      return { id, title }
    } finally {
      this.locks.delete(id)
    }
  }
  async save(p) {
    const file = join(this.dir, digest(p.id))
    const info = summary(p)
    await writeFile(file + '.tmp', serialize({ ...p, glb: null, revisions: [] }), { mode: 0o600 })
    await rename(file + '.tmp', file + '.bin')
    await writeFile(file + '.json.tmp', JSON.stringify(info), { mode: 0o600 })
    await rename(file + '.json.tmp', file + '.json')
    this.drafts.set(p.id, info)
    this.cache.set(p.id, p)
  }
  async create(title) {
    const p = {
      id: randomUUID(),
      title,
      source: 'local',
      entry: 'main.kcl',
      files: { 'main.kcl': Buffer.alloc(0) },
      messages: [],
      version: 0,
      revisions: [],
      updated: new Date().toISOString(),
    }
    await this.save(p)
    return p
  }
  async preview(id, session, signal) {
    if (!session.token || !session.catalog.has(id) || !/^[a-f0-9-]{36}$/.test(id))
      throw Error('Choose a project from your Zoo library.')
    // Null tells the browser to use the live model path, which also caches new builds.
    if (this.cache.has(id) || this.drafts.has(id)) return null
    const r = await api(session.token, '/user/projects/' + id + '/thumbnail', signal, {
      optional: true,
    })
    if (!r) return null
    const type = r.headers.get('content-type')?.split(';')[0]
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) {
      await r.body?.cancel()
      return null
    }
    return { type, data: Buffer.from(await r.arrayBuffer()) }
  }
  async open(id, session, signal) {
    if (this.cache.has(id)) return this.cache.get(id)
    let p = { messages: [], revisions: [], version: 0 }
    const sample = samples.find((s) => s.id === id)
    const cloud = session.catalog.get(id)
    if (this.drafts.has(id)) {
      p = deserialize(await readFile(join(this.dir, digest(id) + '.bin')))
      checkFiles(p.files)
    } else if (sample) {
      const base = join('samples', id)
      Object.assign(p, sample, { files: {} })
      for (const path of await readdir(base))
        if (path.endsWith('.kcl')) p.files[path] = await readFile(join(base, path))
    } else if (cloud && session.token) {
      Object.assign(p, cloud, { files: await download(session.token, id, signal) })
      if (!p.files[p.entry])
        p.entry =
          Object.keys(p.files).find((x) => x.endsWith('main.kcl')) ||
          Object.keys(p.files).find((x) => x.endsWith('.kcl'))
      if (!p.entry) throw Error('This project has no KCL model to open.')
    } else throw Error('Project unavailable. Refresh the list with /ls.')
    if (sample && !p.edited) p.glb = await readFile(join('samples', id, 'render/output.glb'))
    else if (p.files[p.entry]?.length)
      p.glb = await render(session.token, p.files, p.entry, 'glb', signal)
    signal?.throwIfAborted()
    if (this.cache.has(id)) return this.cache.get(id)
    if (this.cache.size >= 12) {
      const old = [...this.cache.keys()].find(
        (key) => !this.locks.has(key) && !this.cache.get(key).revisions.length,
      )
      if (old) this.cache.delete(old)
    }
    p = this.named(p)
    this.cache.set(id, p)
    return p
  }
  async modify(id, version, change) {
    if (this.locks.has(id)) throw Error('This project is busy. Wait for Zookeeper or press Esc.')
    const p = this.cache.get(id)
    if (!p || p.version !== version) throw Error('Project changed. Open it again with /open.')
    this.locks.add(id)
    try {
      const updated = await change(p)
      updated.version = p.version + 1
      updated.updated = new Date().toISOString()
      await this.save(updated)
      return view(updated)
    } finally {
      this.locks.delete(id)
    }
  }
  async undo(id, version) {
    return this.modify(id, version, (p) => {
      if (!p.revisions.length) throw Error('Nothing to undo in this session.')
      return {
        ...p,
        ...p.revisions.at(-1),
        conv: undefined,
        revisions: p.revisions.slice(0, -1),
        messages: [
          ...p.messages,
          { role: 'log', text: 'Previous model restored. Starting a fresh chat.' },
        ],
      }
    })
  }
  async chat({ id, text, version }, token, signal, emit) {
    if (!token) throw Error('Connect to Zoo with /cli or /login first.')
    if (!text.trim() || text.length > 12000) throw Error('Enter a prompt under 12,000 characters.')
    return this.modify(id, version, async (p) => {
      const result = await promptZoo({ project: p, text, signal, emit, token })
      const next = { ...p, conv: result.conv }
      const changed =
        result.updates &&
        (Object.keys(result.updates).length !== Object.keys(p.files).length ||
          Object.entries(result.updates).some(
            ([path, data]) => !p.files[path] || !Buffer.from(p.files[path]).equals(data),
          ))
      if (changed) {
        emit({ status: 'Building model' })
        const files = result.updates
        const entry = files[p.entry]?.length
          ? p.entry
          : Object.keys(files).find((k) => k.endsWith('.kcl') && files[k].length)
        if (!entry) throw Error('No renderable KCL returned. Previous model kept.')
        const glb = await render(token, files, entry, 'glb', signal)
        const { files: oldFiles, glb: oldGlb, edited, entry: oldEntry } = p
        Object.assign(next, {
          files,
          entry,
          glb,
          edited: true,
          revisions: [
            ...p.revisions.slice(-4),
            { files: oldFiles, entry: oldEntry, glb: oldGlb, edited },
          ],
        })
      }
      signal.throwIfAborted()
      next.messages = [
        ...p.messages,
        { role: 'you', text },
        { role: 'zoo', text: result.reply || 'Model updated.' },
      ].slice(-150)
      emit({ changed: !!changed })
      return next
    })
  }
  async exportFile(id, format, token, signal) {
    const p = this.cache.get(id)
    if (!p) throw Error('Open a project first.')
    if (format === 'zip') return Buffer.from(zipSync(p.files))
    if (!p.glb) throw Error('Create a model before exporting.')
    if (format === 'glb') return p.glb
    if (!token) throw Error('Connect to Zoo before exporting.')
    return render(token, p.files, p.entry, format, signal)
  }
}
