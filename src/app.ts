import { ideaAction, viewAction, listIndex, terminalTab } from './keyboard'
import { api, readProject, request, ServerOffline } from './api'
import { Viewer } from './viewer'
import { thumbnail } from './thumbnail'
import { ideaDrawing, ideas } from './ideas'
import { previewStyle, readStyle, saveStyle, screenStyle, styleOptions } from './screen'
import { TerminalSound } from './sound'
type Entry = {
  id: string
  title: string
  source: 'local' | 'personal' | 'organization' | 'sample'
  updated?: string
  edited?: boolean
}
type Message = { role: 'you' | 'zoo' | 'log'; text: string }
type Project = Entry & { messages: Message[]; version: number; hasModel: boolean; undo: boolean }
type PendingPreview = { id: string; controller: AbortController; opening?: Promise<Project> }
type Init = {
  samples: Entry[]
  drafts: Entry[]
  who: { id: string; name: string; email: string } | null
  method: string
  notice?: string
}
const el = (id: string) => document.getElementById(id) as HTMLDivElement
const make = (tag: string, cls: string, text = '') => {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  return e
}
const input = document.getElementById('input') as HTMLTextAreaElement
const viewport = el('viewport'),
  directory = el('directory'),
  transcript = el('transcript'),
  menu = el('menu')
const commands = [
  ['open', 'Open a project by number or name'],
  ['new', 'Create a local project'],
  ['rename', 'Rename the selected project locally'],
  ['back', 'Back to projects'],
  ['style', 'Switch between Retro and Neon'],
  ['sound', 'Toggle sounds'],
  ['undo', 'Restore the previous model'],
  ['export', 'Save STEP, STL, GLB or ZIP'],
  ['view', 'Use 3D controls (Tab)'],
  ['fit', 'Reset the camera'],
  ['spin', 'Toggle rotation'],
  ['edges', 'Toggle edge view'],
  ['ls', 'List or filter projects'],
  ['org', 'Browse organization projects'],
  ['login', 'Sign in through Zoo'],
  ['cli', 'Use this Mac’s Zoo login'],
  ['logout', 'Disconnect this tab'],
  ['help', 'Show commands'],
]
let viewer: Viewer | undefined
let viewing = false
let session: Init = { samples: [], drafts: [], method: '', who: null }
let list: Entry[] = [],
  personal: Entry[] = [],
  org: Entry[] = []
let current: Project | null = null,
  selected = 0,
  preview = '',
  menuIndex = 0,
  selection: string[][] = [],
  scope = 'personal',
  filter = ''
let running: AbortController | null = null,
  previewTimer = 0,
  pendingPreview: PendingPreview | undefined
let pendingRegister = false,
  histIndex = 0,
  clock = 0,
  started = 0
const history: string[] = []
const sound = new TerminalSound()
let savedStyle = readStyle()
function showStyle(style = savedStyle) {
  sound.style = style
  const root = document.documentElement
  if (root.dataset.style === style) return
  root.dataset.style = style
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', style === 'neon' ? '#08081b' : '#041204')
}
showStyle()
function tell(message = '', busy = false) {
  clearInterval(clock)
  el('feedback').textContent = message
  if (busy) {
    started ||= Date.now()
    const tick = () => {
      el('feedback').textContent =
        message + '  ·  ' + Math.floor((Date.now() - started) / 1000) + 's'
    }
    clock = window.setInterval(tick, 1000)
  } else started = 0
  el('feedback').classList.toggle('busy', busy)
}
function focus() {
  const target = viewing ? viewport : input
  target.focus({ preventScroll: true })
}
function switchFocus(toModel: boolean) {
  viewing = toModel
  el('command').hidden = viewing
  el('viewMode').hidden = !viewing
  el('workspace').classList.toggle('viewing', viewing)
  if (viewing) {
    el('viewTitle').textContent = (current ?? list[selected])?.title ?? ''
    el('returnHint').textContent = current ? 'TAB  CHAT' : 'TAB  PROJECTS'
  }
  tell()
  updateInput()
  focus()
}
function keys(items: string[][]) {
  el('keys').replaceChildren(
    ...items.map(([key, label]) => {
      const row = make('span', '')
      row.append(make('b', '', key), document.createTextNode(label))
      return row
    }),
  )
}
function hints() {
  if (viewing) {
    keys([
      ['← ↑ ↓ →', 'orbit'],
      ['shift + arrows', 'pan'],
      ['+ −', 'zoom'],
      ['f', 'fit'],
      ['space', viewer?.spinning ? 'pause' : 'spin'],
      ['e', viewer?.edges ? 'shade' : 'edges'],
    ])
    return
  }
  if (running) {
    keys([['esc', 'cancel']])
    return
  }
  if (!menu.hidden) {
    const styling = previewStyle(selection[menuIndex]?.[0])
    keys([
      ['↑ ↓', styling ? 'preview' : 'select'],
      ['enter', styling ? 'apply' : 'choose'],
      ['tab', 'complete'],
      ['esc', styling ? 'cancel' : 'close'],
    ])
    return
  }
  const model = viewer?.loaded
    ? [['tab', '3D']]
    : canChooseIdea()
      ? [
          ['← →', 'ideas'],
          ['tab', 'use idea'],
        ]
      : []
  if (current)
    keys([
      ['esc', input.value ? 'clear' : 'projects'],
      ...model,
      ['/', 'commands'],
      ['enter', 'send'],
      ...(transcript.scrollHeight > transcript.clientHeight ? [['pgup pgdn', 'chat']] : []),
    ])
  else
    keys([['↑ ↓', 'select'], ['enter', 'open'], ...model, ['/', 'commands'], ['/new', 'project']])
}
function activeOption() {
  const container = selection.length ? menu : !current && !input.value ? directory : null
  const option = container?.querySelector('.active')
  if (container && option) {
    input.setAttribute('aria-controls', container.id)
    input.setAttribute('aria-activedescendant', option.id)
  } else {
    input.removeAttribute('aria-controls')
    input.removeAttribute('aria-activedescendant')
  }
}
function updateInput() {
  input.style.height = 'auto'
  if (input.value) input.style.height = input.scrollHeight + 'px'
  el('placeholder').textContent = input.value
    ? ''
    : running
      ? 'Working…'
      : pendingRegister
        ? 'Type /register to confirm, or Esc to cancel'
        : !session.who
          ? current
            ? 'Type / for commands or /cli to connect to Zoo'
            : 'Open a sample or type /cli to connect to Zoo'
          : current
            ? 'Message Zookeeper or type / for commands'
            : 'Open a project or ask Zookeeper to make something'
  const value = input.value.trimStart()
  const previous = previewStyle(selection[menuIndex]?.[0])
  selection = running ? [] : styleOptions(value, savedStyle)
  menuIndex = Math.max(
    0,
    selection.findIndex(([cmd]) => previewStyle(cmd) === (previous ?? savedStyle)),
  )
  if (!running && /^\/[^\s]*$/.test(value))
    selection = commands.filter(([c]) => c.startsWith(value.toLowerCase().slice(1)))
  if (!running && value.startsWith('/export '))
    selection = ['step', 'stl', 'glb', 'zip']
      .filter((k) => k.startsWith(value.slice(8).toLowerCase()))
      .map((k) => ['export ' + k, k === 'zip' ? 'Project source' : 'Download ' + k.toUpperCase()])
  if (!running && value.startsWith('/open ')) {
    const prefix = value.slice(6).trim().toLowerCase()
    const term = /^\d+$/.test(prefix) ? String(Number(prefix)) : prefix
    selection = list
      .map((p, i) => ['open ' + (i + 1), p.title])
      .filter(([k, v]) =>
        /^\d+$/.test(prefix) ? k.slice(5).startsWith(term) : v.toLowerCase().includes(term),
      )
  }
  drawMenu()
}
function drawMenu() {
  // Preview the screen and its sounds together. Esc restores the saved style.
  showStyle(previewStyle(selection[menuIndex]?.[0]))
  menu.hidden = !selection.length
  menu.replaceChildren(
    ...selection.map(([command, description], i) => {
      const row = make('div', 'option' + (i === menuIndex ? ' active' : ''))
      const state = command === 'sound' ? (sound.enabled ? ' · on' : ' · off') : ''
      row.append(make('span', '', '/' + command), make('span', '', description + state))
      row.id = 'command-' + i
      row.setAttribute('role', 'option')
      row.setAttribute('aria-selected', String(i === menuIndex))
      return row
    }),
  )
  activeOption()
  menu.children[menuIndex]?.scrollIntoView({ block: 'nearest' })
  hints()
}
function setInput(value: string) {
  input.value = value
  updateInput()
  focus()
}
function choose(i: number) {
  const cmd = selection[i]?.[0]
  if (!cmd) return
  if (['open', 'new', 'export'].includes(cmd)) {
    setInput('/' + cmd + ' ')
    sound.play('move')
  } else void submit('/' + cmd)
}
function cancelPreview() {
  clearTimeout(previewTimer)
  pendingPreview?.controller.abort()
  pendingPreview = undefined
}
function setWorking(c: AbortController | null) {
  running = c
  updateInput()
}
function stop() {
  if (running) {
    running.abort()
    sound.play('back')
    return
  }
  if (input.value || pendingRegister) {
    pendingRegister = false
    setInput('')
    tell()
    sound.play('back')
    return
  }
  if (current || filter || scope !== 'personal') void submit('/back')
}
function projectRequest(action: 'preview' | 'open', id: string, signal: AbortSignal) {
  const account = session.method === 'Zoo CLI' ? session.who?.id : undefined
  return readProject(action, id, signal, account, scope)
}
async function openProject(id: string, signal: AbortSignal): Promise<Project> {
  return (await projectRequest('open', id, signal)).json()
}
function source(p: Entry) {
  return {
    sample: 'Zoo Aquarium',
    personal: 'Personal cloud',
    local: 'Local drafts',
    organization: 'Organization',
  }[p.source]
}
function compose() {
  const drafts = new Map(session.drafts.map((p) => [p.id, p]))
  const base = scope === 'organization' ? org : [...session.samples, ...personal]
  const ids = new Set(base.map((p) => p.id))
  const extra = session.drafts.filter(
    (p) =>
      !ids.has(p.id) &&
      (scope === 'organization' ? p.source === 'organization' : p.source !== 'organization'),
  )
  const all = base.map((p) => drafts.get(p.id) || p)
  const merged = [
    ...all.filter((p) => p.source === 'sample'),
    ...extra,
    ...all.filter((p) => p.source !== 'sample'),
  ]
  list = merged.filter((p) => p.title.toLowerCase().includes(filter.toLowerCase()))
}
function remember(p: Project) {
  const info = { id: p.id, title: p.title, source: p.source, edited: p.edited, updated: p.updated }
  session.drafts = [info, ...session.drafts.filter((d) => d.id !== p.id)]
  compose()
}
function heading(lead: string, info: string) {
  el('crumb').replaceChildren(make('strong', '', lead), make('span', '', info))
}
function rows() {
  const scroll = directory.scrollTop
  directory.replaceChildren()
  heading(
    filter ? 'Search · ' + filter : scope === 'organization' ? 'Organization' : 'Projects',
    String(list.length).padStart(2, '0'),
  )
  if (!list.length)
    directory.append(make('div', 'message log', 'No matching projects. Type /ls to reset.'))
  list.forEach((p, i) => {
    if (!i || p.source !== list[i - 1].source) directory.append(make('div', 'cap', source(p)))
    const row = make('div', 'row' + (p.edited ? ' changed' : ''))
    row.setAttribute('role', 'option')
    row.dataset.index = String(i)
    row.id = 'project-' + i
    row.setAttribute('aria-label', p.title + (p.edited ? ' · local edit' : ''))
    row.append(make('span', 'num', String(i + 1).padStart(2, '0')), make('span', 'name', p.title))
    directory.appendChild(row)
  })
  directory.scrollTop = scroll
  highlight()
}
function highlight() {
  for (const row of directory.querySelectorAll<HTMLElement>('.row')) {
    const yes = Number(row.dataset.index) === selected
    row.classList.toggle('active', yes)
    row.setAttribute('aria-selected', String(yes))
    if (yes) {
      if (row.getBoundingClientRect().bottom > directory.getBoundingClientRect().bottom - 20)
        directory.scrollTop +=
          row.getBoundingClientRect().bottom - directory.getBoundingClientRect().bottom + 24
      if (!selected) directory.scrollTop = 0
      else if (row.getBoundingClientRect().top < directory.getBoundingClientRect().top)
        directory.scrollTop +=
          row.getBoundingClientRect().top - directory.getBoundingClientRect().top - 10
    }
  }
  activeOption()
}
function navigateList(key: string) {
  const choices = selection.length > 0
  if (!choices && (current || input.value)) return false
  const container = choices ? menu : directory
  const row = container.querySelector('.active')
  const page = Math.max(1, Math.floor(container.clientHeight / (row?.clientHeight || 32)) - 1)
  const next = listIndex(
    key,
    choices ? menuIndex : selected,
    choices ? selection.length : list.length,
    page,
  )
  if (next === undefined) return false
  if (next === (choices ? menuIndex : selected)) return true
  if (choices) {
    menuIndex = next
    drawMenu()
  } else {
    selected = next
    highlight()
    queuePreview()
  }
  sound.play('move')
  return true
}
const still = el('still')
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
function scanStill(loading: boolean) {
  if (still.hidden) return
  still.ariaBusy = String(loading)
  viewer?.scanPreview(loading && !reducedMotion.matches ? still.querySelector('canvas') : null)
}
reducedMotion.addEventListener('change', () => scanStill(still.ariaBusy === 'true'))
const previewKit = el('previewKit')
const previewLoader = el('previewLoader')
const previewStatus = el('previewStatus')
const ideaPanel = el('ideas')
let ideaIndex = 0
function canChooseIdea() {
  return !ideaPanel.hidden && !input.value && !running && !pendingRegister
}
function drawIdea(index: number) {
  ideaIndex = index
  // Only local drawing primitives are interpolated into the SVG.
  el('drawing').innerHTML = ideaDrawing(ideaIndex)
  el('ideaNumber').textContent =
    'IDEA ' + String(ideaIndex + 1).padStart(2, '0') + '/' + String(ideas.length).padStart(2, '0')
  el('ideaName').textContent = ideas[ideaIndex].name
}
async function useIdea() {
  const project = current || list[selected]
  if (!project) return
  const prompt = ideas[ideaIndex].prompt
  // Open the selected draft first. A message typed at the directory creates a new project.
  if (!current) await submit('/open ' + (selected + 1))
  if (current?.id === project.id && !current.hasModel && canChooseIdea()) setInput(prompt)
}
function clearStill() {
  scanStill(false)
  still.hidden = true
  still.replaceChildren()
}
function empty(text: string, mode: 'idle' | 'loading' | 'kit' | 'ideas' = 'idle') {
  clearStill()
  viewer?.clear()
  preview = ''
  ideaPanel.hidden = mode !== 'ideas'
  previewKit.hidden = mode !== 'loading' && mode !== 'kit'
  previewLoader.hidden = mode !== 'loading'
  previewStatus.textContent = mode === 'kit' ? text : ''
  el('modelNote').textContent = mode === 'kit' ? '' : text
  el('workspace').classList.toggle('empty', !text && mode === 'idle')
  hints()
}
function loadingPreview() {
  // Keep the same animation running across rapid changes of selection.
  if (previewLoader.hidden) empty('', 'loading')
}
function previewReady(key: string) {
  preview = key
  previewKit.hidden = true
  previewLoader.hidden = true
  ideaPanel.hidden = true
  el('modelNote').textContent = ''
  hints()
}
async function showModel(p: Project, signal: AbortSignal, keep = false) {
  if (!p.hasModel) {
    if (!ideaPanel.hidden && preview === p.id + '/ideas') return
    empty('', 'ideas')
    preview = p.id + '/ideas'
    drawIdea(0)
    return
  }
  if (!ideaPanel.hidden) loadingPreview()
  const key = p.id + '/' + p.version
  if (preview === key) return
  if (!viewer) throw Error('3D needs WebGL 2. Open this address in a WebGL-enabled browser.')
  const r = await request('export', { id: p.id, format: 'glb' }, signal)
  const data = await r.arrayBuffer()
  signal.throwIfAborted()
  el('workspace').classList.remove('empty')
  await viewer.load(data, p.id, keep, signal)
  signal.throwIfAborted()
  if (!current && !reducedMotion.matches) viewer.spin()
  clearStill()
  previewReady(key)
}
async function showSavedPreview(item: Entry, signal: AbortSignal) {
  const response = await projectRequest('preview', item.id, signal)
  if (response.headers.get('content-type')?.startsWith('application/json')) return false
  const blob = await response.blob()
  let canvas: HTMLCanvasElement
  try {
    canvas = await thumbnail(blob, signal)
  } catch {
    // A blank or undecodable image needs the same build as a missing thumbnail.
    signal.throwIfAborted()
    return false
  }
  signal.throwIfAborted()
  still.replaceChildren(canvas)
  still.hidden = false
  still.setAttribute('aria-label', item.title + ' · saved preview')
  previewReady(item.id + '/saved')
  scanStill(true)
  return true
}
function retryPreview(delay: number) {
  const message = 'Local server offline. Retrying…'
  if (still.hidden) empty(message, 'kit')
  else el('modelNote').textContent = message
  previewTimer = window.setTimeout(() => queuePreview(delay), delay)
}
function queuePreview(previousDelay = 0) {
  cancelPreview()
  const item = list[selected]
  if (!item) {
    empty('')
    return
  }
  const saved = preview === item.id + '/saved'
  if (!saved && preview.startsWith(item.id + '/')) return
  const cloud = item.source === 'personal' || item.source === 'organization'
  const useThumbnail = cloud && !item.edited
  if (!saved && !previousDelay) loadingPreview()
  const job: PendingPreview = { id: item.id, controller: new AbortController() }
  const queued = performance.now()
  pendingPreview = job
  const { signal } = job.controller
  previewTimer = window.setTimeout(
    async () => {
      try {
        // A thumbnail buys time to skim the list before starting a Zoo build.
        if (saved) scanStill(true)
        if (useThumbnail && !saved && (await showSavedPreview(item, signal))) {
          await new Promise((resolve) => window.setTimeout(resolve, 450))
        }
        signal.throwIfAborted()
        if (useThumbnail && !viewer) throw Error('3D preview needs WebGL 2.')
        el('modelNote').textContent = ''
        job.opening = openProject(item.id, signal)
        const p = await job.opening
        if (pendingPreview !== job) return
        job.opening = undefined
        await showModel(p, signal)
        if (p.hasModel && performance.now() - queued > 1000) sound.play('ready')
      } catch (e) {
        if (pendingPreview !== job) return
        scanStill(false)
        if (e instanceof ServerOffline) retryPreview(Math.min(previousDelay * 2 || 1000, 15000))
        else if (!still.hidden)
          el('modelNote').textContent = '3D unavailable · showing saved preview'
        else if (useThumbnail) empty((e as Error).message, 'kit')
        else empty((e as Error).message)
      } finally {
        if (pendingPreview === job) pendingPreview = undefined
      }
    },
    previousDelay ? 0 : cloud ? 185 : 110,
  )
}
function projects(index = 0) {
  current = null
  selected = index
  directory.hidden = false
  transcript.hidden = true
  transcript.replaceChildren()
  compose()
  selected = Math.min(selected, Math.max(0, list.length - 1))
  rows()
  queuePreview()
  updateInput()
}
function cleanReply(text: string) {
  return text
    .replace(/```[\s\S]*?(?:```|$)/g, '[source hidden]')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\bin main\.kcl\b/gi, 'in this project')
}
function message(m: Message) {
  const block = make('div', 'message ' + m.role)
  if (m.role !== 'log') block.append(make('div', 'cap', m.role === 'you' ? '> You' : 'Zookeeper'))
  const text = make('div', '', m.role === 'zoo' ? cleanReply(m.text) : m.text)
  block.append(text)
  transcript.append(block)
  transcript.scrollTop = transcript.scrollHeight
  return text
}
function projectHeading(p: Project) {
  heading(p.title, p.edited ? '* Local edit' : p.source === 'local' ? 'Local' : 'Local copy')
}
function conversation(p: Project) {
  current = p
  transcript.hidden = false
  directory.hidden = true
  projectHeading(p)
  transcript.replaceChildren()
  if (!p.messages.length)
    message({
      role: 'log',
      text: p.hasModel
        ? 'Model ready. Ask a question or describe a change.'
        : 'What should we build?',
    })
  p.messages.forEach(message)
  updateInput()
}
async function enter(p: Project, signal: AbortSignal) {
  conversation(p)
  tell()
  if (p.hasModel && !preview.startsWith(p.id + '/')) loadingPreview()
  await showModel(p, signal)
}
async function chat(text: string, signal: AbortSignal) {
  if (!current) {
    scope = 'personal'
    filter = ''
    const p = await api<Project>('new', { title: text.replace(/\s+/g, ' ').slice(0, 48) }, signal)
    remember(p)
    await enter(p, signal)
  }
  const p = current!
  tell('Contacting Zookeeper', true)
  message({ role: 'you', text })
  const reply = message({ role: 'zoo', text: '' })
  reply.classList.add('stream')
  const response = await request('chat', { id: p.id, text, version: p.version }, signal)
  let buffer = '',
    streamed = '',
    changed = false,
    finished = false
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      const event = JSON.parse(line)
      if (event.error) throw Error(event.error)
      if (event.status) tell(event.status, true)
      if (event.delta) {
        const atEnd = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 3
        streamed += event.delta
        reply.textContent = cleanReply(streamed)
        if (atEnd) transcript.scrollTop = transcript.scrollHeight
      }
      if (event.changed) changed = true
      if (event.project) {
        const fresh = event.project as Project
        remember(fresh)
        conversation(fresh)
        if (changed) await showModel(fresh, signal, true)
        else if (fresh.hasModel && preview) preview = fresh.id + '/' + fresh.version
        tell(changed ? 'Saved locally. Type /undo to restore the previous model.' : '')
        finished = true
      }
    }
  }
  if (!finished) throw Error('Connection interrupted. Reopen this project.')
}
function findProject(arg: string) {
  if (/^\d+$/.test(arg)) return list[Number(arg) - 1]
  const name = arg.toLowerCase()
  return (
    list.find((p) => p.title.toLowerCase() === name) ||
    list.find((p) => p.title.toLowerCase().includes(name))
  )
}
function updateTitle(id: string, title: string) {
  for (const entries of [session.drafts, session.samples, personal, org]) {
    const entry = entries.find((p) => p.id === id)
    if (entry) entry.title = title
  }
  // Keep the renamed row selected even when it no longer matches /ls.
  if (!title.toLowerCase().includes(filter.toLowerCase())) filter = ''
  compose()
  selected = Math.max(
    0,
    list.findIndex((p) => p.id === id),
  )
  if (current) {
    current.title = title
    projectHeading(current)
  } else rows()
  if (!still.hidden) still.setAttribute('aria-label', title + ' · saved preview')
}
async function submit(override?: string) {
  if (running) return
  let value = (override ?? input.value).trim()
  if (!value && pendingRegister) return
  if (!value && !current && list[selected]) value = '/open ' + (selected + 1)
  if (!value) return
  if (!current && /^\d+$/.test(value)) value = '/open ' + value
  if (
    !current &&
    !value.startsWith('/') &&
    list.some((p) => p.title.toLowerCase() === value.toLowerCase())
  )
    value = '/open ' + value
  const [verb, ...args] = value.split(/\s+/),
    arg = args.join(' '),
    command = verb.toLowerCase()
  const renameTarget = current ?? list[selected]
  if (command === '/rename') {
    if (!renameTarget) return tell('Select a project to rename.')
    if (!arg) {
      const prefix = '/rename '
      setInput(prefix + renameTarget.title)
      input.setSelectionRange(prefix.length, input.value.length)
      tell('Edit the local name · Enter saves · Esc cancels')
      return
    }
    if (arg.length > 96) return tell('Use a name of up to 96 characters.')
  }
  // Local preferences leave pending previews and camera controls intact.
  if (command === '/sound') {
    const option = arg.toLowerCase()
    if (option && option !== 'on' && option !== 'off') return tell('Use /sound on or /sound off.')
    const enabled = option ? option === 'on' : !sound.enabled
    const saved = sound.setEnabled(enabled)
    setInput('')
    tell('Sound ' + (enabled ? 'on' : 'off') + (saved ? '.' : ' for this tab.'))
    sound.play('accept')
    return
  }
  if (command === '/style') {
    if (!arg) {
      setInput('/style ')
      sound.play('move')
      return
    }
    const style = screenStyle(arg)
    if (!style) return tell('Use /style retro or /style neon.')
    savedStyle = style
    setInput('')
    sound.play('accept')
    tell(saveStyle(style) ? '' : 'Style applied for this tab. Browser storage is unavailable.')
    return
  }
  const modelCommand = ['/view', '/fit', '/spin', '/edges'].includes(value.toLowerCase())
  if (modelCommand && !current && !viewer?.loaded && list[selected]) {
    await submit('/open ' + (selected + 1))
    if (!current) return
  }
  if (modelCommand && !viewer?.loaded) {
    tell('Open a 3D model first.')
    return
  }
  sound.play(command === '/back' ? 'back' : 'accept')
  const match = command === '/open' && arg ? findProject(arg) : undefined
  // Enter takes ownership of a build already in progress for the selected row.
  const pending =
    pendingPreview?.opening && pendingPreview.id === match?.id ? pendingPreview : undefined
  const resumeSaved = pendingPreview && !still.hidden && !match
  if (pending) pendingPreview = undefined
  else if (command !== '/rename') cancelPreview()
  tell()
  if (history.at(-1) !== value) history.push(value)
  histIndex = history.length
  const c = pending?.controller ?? new AbortController(),
    signal = c.signal
  const wasRegister = pendingRegister
  pendingRegister = false
  setInput('')
  setWorking(c)
  let prompt = false
  try {
    switch (command) {
      case '/ls':
      case '/projects':
      case '/org':
      case '/back': {
        const id = current?.id
        if (command === '/back' && !current) {
          scope = 'personal'
          filter = ''
        }
        if (command !== '/back') {
          scope = command === '/org' ? 'organization' : 'personal'
          filter = arg
          tell('Loading projects', true)
          const items = await api<Entry[]>('list', { scope }, signal)
          if (scope === 'personal') personal = items
          else org = items
          tell()
        }
        compose()
        projects(
          Math.max(
            0,
            list.findIndex((p) => p.id === id),
          ),
        )
        break
      }
      case '/open': {
        if (!arg) {
          setInput('/open ')
          break
        }
        if (!match) throw Error('Project not found. Try /ls or /open 01.')
        if (!current && !preview.startsWith(match.id + '/')) loadingPreview()
        if (preview === match.id + '/saved') scanStill(true)
        selected = list.indexOf(match)
        highlight()
        tell('Opening ' + match.title, true)
        const p = await (pending?.opening ?? openProject(match.id, signal))
        await enter(p, signal)
        break
      }
      case '/rename': {
        const { id, title } = await api<{ id: string; title: string }>(
          'rename',
          { id: renameTarget.id, title: arg },
          signal,
        )
        updateTitle(id, title)
        tell('Renamed locally to ' + title)
        break
      }
      case '/new': {
        if (!arg) {
          setInput('/new ')
          tell('Give your project a name.')
          break
        }
        const p = await api<Project>('new', { title: arg }, signal)
        scope = 'personal'
        filter = ''
        remember(p)
        await enter(p, signal)
        break
      }
      case '/undo': {
        if (!current?.undo) throw Error('No edit to undo in this session.')
        const p = await api<Project>('undo', { id: current.id, version: current.version }, signal)
        remember(p)
        conversation(p)
        await showModel(p, signal, true)
        break
      }
      case '/export': {
        const p = current || list[selected]
        if (!p) throw Error('Open a project first.')
        const format = (arg || 'step').toLowerCase()
        if (!['step', 'stl', 'glb', 'zip'].includes(format))
          throw Error('Use /export step, stl, glb or zip.')
        tell('Preparing ' + format.toUpperCase(), true)
        if (!current) await api('open', { id: p.id }, signal)
        const a = document.createElement('a')
        const r = await request('export', { id: p.id, format }, signal)
        a.download = p.title.replace(/[^\w-]/g, '-') + '.' + format
        a.href = URL.createObjectURL(await r.blob())
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 30000)
        tell('Download ready · ' + a.download)
        break
      }
      case '/view':
        switchFocus(true)
        break
      case '/fit':
        viewer?.fit()
        break
      case '/spin':
        tell(viewer?.spin() ? 'Rotating · /spin to stop' : 'Rotation stopped')
        break
      case '/edges':
        viewer?.wire()
        break
      case '/login':
      case '/register': {
        if (command === '/register' && !wasRegister) throw Error('Start with /login.')
        tell('Checking Zoo login', true)
        const info = await api<{ url?: string }>(
          'login',
          { confirm: wasRegister && command === '/register' ? 'register retrocad' : '' },
          signal,
        )
        if (info.url) {
          location.assign(info.url)
          return
        }
        pendingRegister = true
        tell(
          'Browser sign-in needs a development app on your Zoo account. /register creates “retrocad” with a localhost callback. Esc keeps your current session.',
        )
        break
      }
      case '/cli':
      case '/logout':
        await api(command.slice(1), {}, signal)
        location.reload()
        return
      case '/help':
      case '/':
        setInput('/')
        break
      default:
        if (value.startsWith('/')) throw Error('Unknown command. Type / for the list.')
        if (!session.who) throw Error('Connect to Zoo with /cli or /login first.')
        prompt = true
        await chat(value, signal)
        sound.play('ready')
    }
  } catch (e) {
    if (match) scanStill(false)
    if (!signal.aborted) sound.play('error')
    if (prompt && current) conversation(current)
    if (!current && match && e instanceof ServerOffline) {
      tell()
      return retryPreview(1000)
    }
    if (current && !previewLoader.hidden) empty('')
    if (!current && match && !previewLoader.hidden) empty('', 'kit')
    tell(signal.aborted ? 'Cancelled.' : (e as Error).message)
    if ((prompt || command === '/rename') && !signal.aborted && !input.value) setInput(value)
  } finally {
    setWorking(null)
    // A command can interrupt the preview without leaving the list.
    if (!current && !pendingPreview && (!previewLoader.hidden || resumeSaved)) queuePreview()
  }
}
function controlModel(e: KeyboardEvent) {
  if (e.key === 'Tab' || e.key === 'Escape') {
    if (!e.repeat) {
      switchFocus(false)
      sound.play('back')
    }
    return
  }
  const action = viewAction(e)
  if (!viewer || !action) return
  if (!e.repeat) sound.play('move')
  switch (action.type) {
    case 'orbit':
      viewer.orbitBy(action.x, action.y)
      break
    case 'pan':
      viewer.panBy(action.x, action.y)
      break
    case 'zoom':
      viewer.zoomBy(action.amount)
      break
    case 'fit':
      viewer.fit()
      break
    case 'edges':
      viewer.wire()
      break
    case 'spin':
      viewer.spin()
      break
  }
  hints()
}

input.placeholder = ' '
input.oninput = () => {
  histIndex = history.length
  updateInput()
  sound.play('key')
}
document.onkeydown = (e) => {
  // Restore native editing (including paste and dead keys) before handling shortcuts.
  if (!viewing && document.activeElement !== input) focus()
  if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return
  if (viewing) {
    e.preventDefault()
    controlModel(e)
    return
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    if (!e.repeat) stop()
    return
  }
  if (e.key === 'Tab' && !e.shiftKey) {
    // Reserve Tab while loading, too. Otherwise it leaves the only tab stop.
    e.preventDefault()
    const action = terminalTab({
      busy: !!running || e.repeat,
      menu: !!selection.length,
      ideas: canChooseIdea(),
      model: !!viewer?.loaded,
    })
    if (action === 'complete') {
      setInput('/' + selection[menuIndex][0] + ' ')
      sound.play('move')
    } else if (action === 'use') {
      if (current) sound.play('accept')
      void useIdea()
    } else if (action === 'view') {
      switchFocus(true)
      sound.play('accept')
    }
    return
  }
  if (current && !selection.length && (e.key === 'PageDown' || e.key === 'PageUp')) {
    e.preventDefault()
    transcript.scrollTop += transcript.clientHeight * 0.85 * (e.key === 'PageDown' ? 1 : -1)
    return
  }
  if (running) {
    if (e.key === 'Enter' && !e.shiftKey) e.preventDefault()
    return
  }
  if (canChooseIdea()) {
    const action = ideaAction(e, ideaIndex, ideas.length)
    if (action !== undefined) {
      e.preventDefault()
      if (typeof action === 'number') {
        drawIdea(action)
        sound.play('move')
      }
      return
    }
  }
  if (e.shiftKey) return
  if (navigateList(e.key)) {
    e.preventDefault()
    return
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    // Don't replace a draft while moving the caret through it.
    if (input.value && histIndex === history.length) return
    e.preventDefault()
    const offset = e.key === 'ArrowDown' ? 1 : -1
    histIndex = Math.min(history.length, Math.max(0, histIndex + offset))
    setInput(history[histIndex] || '')
    return
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    if (e.repeat) return
    if (selection.length) choose(menuIndex)
    else void submit()
  }
}
// Allow native caret placement in the prompt. The rest of the UI remains keyboard only.
document.addEventListener('pointerdown', (event) => {
  if (event.target === input) return
  event.preventDefault()
  focus()
})
window.addEventListener('focus', focus)
el('command').onsubmit = (e) => {
  e.preventDefault()
  if (!viewing) void submit()
}
async function boot() {
  tell('Loading projects', true)
  try {
    viewer = new Viewer(viewport)
  } catch {
    empty('WebGL 2 unavailable')
  }
  try {
    session = await api<Init>('init')
    el('account').textContent = session.who?.email ?? 'LOCAL'
    el('account').classList.toggle('offline', !session.who)
    el('account').setAttribute('aria-label', session.method)
    projects()
    tell(session.notice || '')
    focus()
    if (session.who) {
      personal = await api<Entry[]>('list')
      if (scope === 'personal') {
        compose()
        if (!current) rows()
      }
      updateInput()
    }
  } catch (e) {
    tell((e as Error).message)
  }
}
void boot()
