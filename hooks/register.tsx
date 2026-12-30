import { atom, read, update } from 'claude-code'
import type { EngineInterface, FsEntry, Register, RenderElement } from 'claude-code'

import type { Failure, Folder, Layout, Origin, Report, Run, RunStatus, Snapshot, Task, View } from '../types'
import { parsePage, toTask, zoneOffset } from './cloud'
import { CATALOGS, LANGUAGES, explain, languageOf } from './i18n'
import type { ColorName, Messages } from './i18n'
import { taskIcon, toolIcon } from './icon'
import { EMPTY_LAYOUT, addFolder, assign, conceal, excuse, paint, removeFolder, rename, speak } from './layout'
import type { Edit } from './layout'
import { runLink, taskLink } from './links'
import { createdAtOf, descriptionOf, liveOf, localeOf, ownerOf, parseRegistry, toLocalTask, toSession } from './local'
import type { Json, Live, Session } from './local'
import { MAX_RUNS, mergeRuns, parseLog } from './log'
import { layMap, shortTitle, TOOL_WIDTH } from './map'
import type { Area, Card, Wire } from './map'
import {
  UNSORTED, allTasks, buildTree, describeCron, exactly, findNode, folderOf, formatDate, missedRun, nextRun, pendingRun, progressOf, prune, relative, statusOf,
} from './model'
import type { Node, Status } from './model'
import { drawings } from './wires'

const PANE = 'task-tree'
/** Couleurs proposées pour un dossier : lisibles en trait et en fond léger, en clair comme en sombre. */
const PALETTE: { value: string; name: ColorName }[] = [
  { value: '#2f8fd8', name: 'blue' }, { value: '#5b6ee1', name: 'indigo' }, { value: '#8a63d2', name: 'violet' },
  { value: '#a855a0', name: 'plum' }, { value: '#c9477a', name: 'pink' }, { value: '#d14d41', name: 'red' },
  { value: '#d9822b', name: 'orange' }, { value: '#b8860b', name: 'ochre' }, { value: '#6b8e23', name: 'olive' },
  { value: '#3f9b57', name: 'green' }, { value: '#2ca58d', name: 'emerald' }, { value: '#0e9aa7', name: 'turquoise' },
  { value: '#946c3f', name: 'brown' }, { value: '#7d8590', name: 'gray' },
]
const VEIL = '#00000059'
/** Fond des demandes et de leurs cartes : ambre léger, en clair comme en sombre. */
const AMBER = { fill: '#c98a1b24', hover: '#c98a1b40' }
const REFRESH_EVERY = 5 * 60_000
const REDRAW_EVERY = 60_000
/** Hauteur d'un trait de deux pixels, en lignes. */
const STROKE = 0.1
/** Marges du panneau agrandi, en colonnes et en demi-lignes : l'app n'en laisse aucune, alors qu'elle en met au panneau réduit. */
const EDGE = { x: 3, y: 2 }
const MAX_PAGES = 20

const EMPTY: Snapshot = { tasks: [], layout: EMPTY_LAYOUT, readAt: null, isLoading: true, errors: [], locale: null, zone: null, offsetMinutes: 0 }

const snapshot = atom({ plugin: 'task-tree', key: 'snapshot' } as const, EMPTY, { shape: 'snapshot-4' })
const view = atom({ plugin: 'task-tree', key: 'view' } as const, { focus: null, selected: null, top: 0, showDone: false, showPaused: false, showHidden: false, showSettings: false } as View, { shape: 'view-5' })
const reports = atom({ plugin: 'task-tree', key: 'reports' } as const, {} as Record<string, Report>, { shape: 'reports-2' })
/** Dernière minute dessinée : la changer redessine le panneau, et ses durées restent justes. */
const minute = atom({ plugin: 'task-tree', key: 'minute' } as const, 0, { shape: 'minute-1' })

const GLYPH: Record<Status, string> = { waiting: '◆', running: '▶', late: '!', active: '●', planned: '○', paused: '‖', done: '✓' }
const TONE: Partial<Record<Status, 'success' | 'warning' | 'error'>> = { waiting: 'warning', running: 'success', late: 'error' }

const RUN_GLYPH: Record<RunStatus, string> = { done: '✓', running: '▶', blocked: '!', failed: '✗', unknown: '?' }
const RUN_TONE: Partial<Record<RunStatus, 'success' | 'warning' | 'error'>> = { done: 'success', running: 'success', blocked: 'warning', failed: 'error' }

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** L'app écrit l'identifiant de la tâche dans les derniers Kio du fichier, et la date de création au début. */
const TAIL = 32_768
const HEAD = 4_096
const BATCH = 24
const MAX_TRIES = 5

type SessionFile = { path: string; stamp: string; size: number }
type Owner = { stamp: string; task: string | null; createdAt: number }
type LocalRead = Pick<Snapshot, 'tasks' | 'layout' | 'locale' | 'zone' | 'offsetMinutes'> & { errors: string[] }

/** Les fichiers de session sont lourds et changent peu : seuls les nouveaux ou les modifiés sont relus. */
const owners = new Map<string, Owner>()
const sessions = new Map<string, { stamp: string; session: Session }>()

const inBatches = async <In, Out>(items: readonly In[], work: (item: In) => Promise<Out>): Promise<PromiseSettledResult<Out>[]> => {
  const done: PromiseSettledResult<Out>[] = []
  for (let from = 0; from < items.length; from += BATCH) {
    done.push(...(await Promise.allSettled(items.slice(from, from + BATCH).map(work))))
  }
  return done
}

const readHome = async ($: EngineInterface): Promise<string> => {
  const home = await $.env.get('HOME')
  if (!home) throw new Error('app-not-found')
  return home
}

const readOwner = async ($: EngineInterface, { path, stamp, size }: SessionFile): Promise<Owner> => {
  const known = owners.get(path)
  // Une session garde sa tâche ; une session sans tâche peut encore être en cours d'écriture.
  if (known && (known.task !== null || known.stamp === stamp)) return known
  const task = ownerOf(await $.fs.read(path, { offset: Math.max(0, size - TAIL), length: TAIL }))
  const found = { stamp, task, createdAt: task === null ? 0 : createdAtOf(await $.fs.read(path, { offset: 0, length: HEAD })) }
  owners.set(path, found)
  return found
}

const readSession = async ($: EngineInterface, { path, stamp }: SessionFile): Promise<Session> => {
  const known = sessions.get(path)
  if (known?.stamp === stamp) return known.session
  const session = toSession(JSON.parse(await $.fs.read(path)) as Json)
  sessions.set(path, { stamp, session })
  return session
}

/** Dernières sessions de chaque tâche, la plus récente d'abord. */
const readRuns = async ($: EngineInterface, files: readonly SessionFile[], errors: string[]): Promise<Map<string, Session[]>> => {
  const byTask = new Map<string, { file: SessionFile; createdAt: number }[]>()
  let unreadable = 0
  const found = await inBatches(files, async file => ({ file, owner: await readOwner($, file) }))
  for (const answer of found) {
    if (answer.status === 'rejected') {
      unreadable += 1
      continue
    }
    const { file, owner: { task, createdAt } } = answer.value
    if (task !== null) byTask.set(task, [...(byTask.get(task) ?? []), { file, createdAt }])
  }
  const runs = new Map<string, Session[]>()
  for (const [task, all] of byTask) {
    const latest = all.sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_RUNS)
    const answers = await inBatches(latest, async one => readSession($, one.file))
    unreadable += answers.filter(answer => answer.status === 'rejected').length
    runs.set(task, answers.flatMap(answer => (answer.status === 'fulfilled' ? [answer.value] : [])))
  }
  if (unreadable > 0) errors.push(`sessions-unreadable: ${unreadable}`)
  return runs
}

/** Sessions au travail ou en attente d'une réponse, par identifiant. */
const readLive = async ($: EngineInterface, home: string, now: number): Promise<Map<string, Live['state']>> => {
  const folder = `${home}/.claude/sessions`
  const entries = await $.fs.list(folder).catch(() => [] as FsEntry[])
  const states = await inBatches(entries.filter(entry => /^\d+\.json$/.test(entry.name)), async entry => liveOf(await $.fs.read(`${folder}/${entry.name}`), now))
  return new Map(states.flatMap(state => (state.status === 'fulfilled' && state.value !== null ? [[state.value.id, state.value.state] as const] : [])))
}

/** Dossiers de sessions de l'app : un par compte et organisation. */
const listStores = async ($: EngineInterface, root: string): Promise<{ path: string; entries: FsEntry[] }[]> => {
  if (!(await $.fs.exists(root))) return []
  const stores: { path: string; entries: FsEntry[] }[] = []
  for (const account of (await $.fs.list(root)).filter(entry => entry.kind === 'dir')) {
    for (const organization of (await $.fs.list(`${root}/${account.name}`)).filter(entry => entry.kind === 'dir')) {
      const path = `${root}/${account.name}/${organization.name}`
      stores.push({ path, entries: await $.fs.list(path) })
    }
  }
  return stores
}

/** Rangement enregistré ; avant la première modification, celui du fichier des versions 0.3 et antérieures. */
const openLayout = async ($: EngineInterface): Promise<{ layout: Layout; version: number }> => {
  const { value, version } = await $.store.get('layout', { isVersioned: true })
  if (value !== undefined) return { layout: { ...EMPTY_LAYOUT, ...(value as Partial<Layout>) }, version }
  const old = `${await readHome($)}/.claude/task-tree/layout.json`
  if (!(await $.fs.exists(old))) return { layout: EMPTY_LAYOUT, version }
  return { layout: { ...EMPTY_LAYOUT, ...(JSON.parse(await $.fs.read(old)) as Partial<Layout>) }, version }
}

/** Applique la modification au rangement tel qu'il est maintenant : d'autres sessions peuvent l'avoir changé. */
const editLayout = async ($: EngineInterface, edit: Edit): Promise<Layout> => {
  for (let tries = 0; tries < MAX_TRIES; tries += 1) {
    const { layout, version } = await openLayout($)
    const edited = edit(layout)
    if ((await $.store.set('layout', edited, { ifVersion: version })).isSet) return edited
  }
  throw new Error('layout-busy')
}

/** Lit les tâches planifiées que l'app garde sur ce Mac. Rien n'y est jamais écrit. */
const readLocal = async ($: EngineInterface, now: number): Promise<LocalRead> => {
  const errors: string[] = []
  const home = await readHome($)
  const app = `${home}/Library/Application Support/Claude`
  const stores = await listStores($, `${app}/claude-code-sessions`)
  // Sans registre, il n'y a simplement pas de tâche locale ; sans le dossier de l'app, il y a un problème.
  if (stores.length === 0 && !(await $.fs.exists(app))) errors.push('app-not-found')
  const registries = stores.filter(store => store.entries.some(entry => entry.name === 'scheduled-tasks.json'))
  const files = registries.length === 0 ? [] : stores.flatMap(({ path, entries }) =>
    entries.filter(entry => /^local_.*\.json$/.test(entry.name)).map(entry => ({ path: `${path}/${entry.name}`, stamp: `${entry.mtimeMs}:${entry.size}`, size: entry.size })))

  const [{ layout }, live, runs] = await Promise.all([openLayout($), readLive($, home, now), readRuns($, files, errors)])
  // Le reste des réglages de l'app ne regarde pas le panneau : seul le début du fichier est lu.
  const locale = localeOf(await $.fs.read(`${app}/config.json`, { offset: 0, length: 128 }).catch(() => ''))
  // Le nom du fuseau date juste malgré l'heure d'été.
  const clock = await $.fs.stat('/etc/localtime', { resolve: true }).catch(() => null)
  const zone = clock?.realPath?.split('/zoneinfo/')[1] ?? null
  const offsetMinutes = (zone === null ? null : zoneOffset(zone, now)) ?? -new Date(now).getTimezoneOffset()

  const tasks: Task[] = []
  for (const { path } of registries) {
    for (const entry of parseRegistry(await $.fs.read(`${path}/scheduled-tasks.json`))) {
      const head = entry.filePath === '' ? '' : await $.fs.read(entry.filePath, { offset: 0, length: HEAD }).catch(() => '')
      tasks.push(toLocalTask(entry, { home, offsetMinutes, live, sessions: runs.get(entry.id) ?? [], description: descriptionOf(head) }))
    }
  }
  return { tasks, layout, errors, locale, zone, offsetMinutes }
}

const readCloud = async ($: EngineInterface, now: number): Promise<Task[]> => {
  const tasks: Task[] = []
  let cursor: string | null = null
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const answer = await $.tool.call({ tool: 'RemoteTrigger', action: 'list', ...(cursor ? { cursor } : {}) })
    if (answer.deny !== undefined) throw new Error(answer.deny)
    if (answer.isError) throw new Error(answer.text?.slice(0, 160) ?? 'call-refused')
    const { status, json } = answer.result as { status: number; json: string }
    if (status !== 200) throw new Error(`bad-status: ${status}`)
    const { items, cursor: following } = parsePage(json)
    for (const item of items) {
      const task = toTask(item, now)
      if (task) tasks.push(task)
    }
    if (!following || following === cursor) return tasks
    cursor = following
  }
  throw new Error('too-many-pages')
}

/** Le cloud ne garde que le dernier départ : les précédents sont notés ici au fil des lectures. */
const rememberFires = async ($: EngineInterface, tasks: Task[]): Promise<Task[]> => {
  const seen = ((await $.store.get('fires')) ?? {}) as Record<string, Run[]>
  const merged = tasks.map(task => (task.isPersistent ? task : { ...task, runs: mergeRuns(seen[task.key] ?? [], task.runs) }))
  await $.store.set('fires', Object.fromEntries(merged.filter(task => !task.isPersistent && task.runs.length > 0).map(task => [task.key, task.runs])))
  return merged
}

const readLog = async ($: EngineInterface, task: Task, fire: Run, now: number): Promise<Run[]> => {
  const answer = await $.tool.call({ tool: 'RemoteTrigger', action: 'get_run_log', session_id: fire.sessionId })
  if (answer.deny !== undefined) throw new Error(answer.deny)
  if (answer.isError) throw new Error(answer.text?.slice(0, 160) ?? 'call-refused')
  const { status, json, summary } = answer.result as { status: number; json: string; summary?: string }
  if (status !== 200) throw new Error(`bad-status: ${status}`)
  const hasOlder = Boolean((JSON.parse(json) as { next_cursor?: string | null }).next_cursor)
  return parseLog(summary ?? '', task, fire, hasOlder, now)
}

/** Lit les bilans d'une tâche cloud ; ceux du Mac arrivent avec la liste. */
const loadReport = async ($: EngineInterface, task: Task) => {
  if (task.origin === 'local' || task.runs.length === 0) return
  const set = (patch: Partial<Report>) =>
    update($, reports, all => ({ ...all, [task.key]: { runs: [], isLoading: false, error: null, ...all[task.key], ...patch } }))
  await set({ isLoading: true, error: null })
  const now = await $.clock.now()
  const fires = task.isPersistent ? task.runs.slice(0, 1) : task.runs
  const answers = await Promise.allSettled(fires.map(fire => readLog($, task, fire, now)))
  const failure = answers.find(answer => answer.status === 'rejected')
  await set({
    // Une exécution dont le journal est illisible reste listée, sans bilan.
    runs: answers.flatMap((answer, index) => (answer.status === 'fulfilled' ? answer.value : fires.slice(index, index + 1))),
    isLoading: false,
    error: failure ? reason(failure.reason) : null,
  })
}

/** Textes dans la langue du moment. */
const messages = async ($: EngineInterface): Promise<Messages> => {
  const { layout, locale } = await read($, snapshot)
  return CATALOGS[languageOf(layout.language, locale)]
}

/** Avant la première lecture, reprend la langue de la dernière session. */
const recallLanguage = async ($: EngineInterface) => {
  const saved = await $.store.get('language').catch(() => null)
  if (typeof saved === 'string') await update($, snapshot, state => ({ ...state, locale: state.locale ?? saved }))
}

/** Le panneau ne s'ouvre que sur demande : fermé, rien n'est lu et rien ne le rouvre. */
const isOpen = async ($: EngineInterface) => (await $.ui.panes()).some(pane => pane.id === PANE)

/** Garde la langue pour la prochaine session, et refait le titre du panneau si elle change. */
const rememberLanguage = async ($: EngineInterface) => {
  const { layout, locale } = await read($, snapshot)
  if (layout.language === undefined && locale === null) return
  const language = languageOf(layout.language, locale)
  if ((await $.store.get('language')) === language) return
  await $.store.set('language', language)
  if (await isOpen($)) await $.ui.open({ id: PANE, title: CATALOGS[language].title })
}

const change = ($: EngineInterface, patch: Partial<View>) => update($, view, current => ({ ...current, ...patch }))

/** Ouvre la fiche tout de suite, à la hauteur visible ; les bilans arrivent ensuite. */
const openTask = async ($: EngineInterface, task: Task, top: number) => {
  await change($, { selected: task.key, top })
  // Clic juste après un défilement : la hauteur connue peut dater, on ramène alors la fiche à l'écran.
  void $.ui.scroll({ in: PANE, to: { key: 'close' } }).catch(() => undefined)
  void loadReport($, task)
}

/** Ouvre un lien `claude://` dans l'app, sur ce Mac. */
const follow = async ($: EngineInterface, link: () => string) => {
  try {
    const { exitCode, stderr } = await $.process.run(['/usr/bin/open', link()], { timeoutMs: 10_000 })
    if (exitCode !== 0) throw new Error(stderr.trim() || `exit-code: ${exitCode}`)
  } catch (error) {
    const m = await messages($)
    $.ui.toast(m.failures.open(explain(m, reason(error))))
  }
}

/** Relit tout. Une source en échec garde ses dernières tâches connues. */
const refresh = async ($: EngineInterface) => {
  await update($, snapshot, state => ({ ...state, isLoading: true }))
  const now = await $.clock.now()
  const [local, cloud] = await Promise.allSettled([
    readLocal($, now),
    readCloud($, now).then(tasks => rememberFires($, tasks)),
  ])
  await update($, snapshot, state => ({
    tasks: [
      ...(local.status === 'fulfilled' ? local.value.tasks : state.tasks.filter(task => task.origin === 'local')),
      ...(cloud.status === 'fulfilled' ? cloud.value : state.tasks.filter(task => task.origin === 'cloud')),
    ],
    layout: local.status === 'fulfilled' ? local.value.layout : state.layout,
    locale: local.status === 'fulfilled' ? local.value.locale : state.locale,
    zone: local.status === 'fulfilled' ? local.value.zone : state.zone,
    offsetMinutes: local.status === 'fulfilled' ? local.value.offsetMinutes : state.offsetMinutes,
    readAt: now,
    isLoading: false,
    errors: [
      ...(local.status === 'fulfilled'
        ? local.value.errors.map((message): Failure => ({ source: 'other', reason: message }))
        : [{ source: 'local', reason: reason(local.reason) } as const]),
      ...(cloud.status === 'rejected' ? [{ source: 'cloud', reason: reason(cloud.reason) } as const] : []),
    ],
  }))
  await rememberLanguage($)
}

const saveLayout = async ($: EngineInterface, edit: Edit): Promise<Layout | null> => {
  try {
    const layout = await editLayout($, edit)
    await update($, snapshot, state => ({ ...state, layout }))
    return layout
  } catch (error) {
    const m = await messages($)
    $.ui.toast(m.failures.save(explain(m, reason(error))))
    return null
  }
}

/** Crée un dossier, le dit, et l'amène à l'écran : le champ est en bas, l'arbre bien plus haut. */
const createFolder = async ($: EngineInterface, label: string, parent: string | null) => {
  const layout = await saveLayout($, addFolder(label, parent))
  const created = layout?.folders.at(-1)
  if (!created) return
  $.ui.toast((await messages($)).folder.created(created.label))
  await $.ui.scroll({ in: PANE, to: { key: `folder-${created.id}` }, block: 'center' }).catch(() => undefined)
}

const dropFolder = async ($: EngineInterface, folder: Folder) => {
  if (await saveLayout($, removeFolder(folder.id))) await change($, { focus: folder.parent })
}

/** Une fois la dernière tâche remise dans l'arbre, la suivante que l'on cache doit bien disparaître. */
const setConcealed = async ($: EngineInterface, key: string, isHidden: boolean) => {
  const layout = await saveLayout($, conceal(key, isHidden))
  if (layout && !layout.hidden) await change($, { showHidden: false })
}

/**
 * Agrandit le panneau. L'app le réduit d'elle-même quand on quitte la session, sans le dire au moteur, qui le croit
 * encore agrandi et ne transmet pas une demande identique : l'ouvrir d'abord à sa taille ordinaire la rend nouvelle.
 */
const expand = async ($: EngineInterface, title: string) => {
  await $.ui.open({ id: PANE, title })
  await $.ui.open({ id: PANE, title, placement: 'full' })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    const refreshIfOpen = async () => {
      if (await isOpen($)) await refresh($)
    }
    await recallLanguage($)
    await $.command.register({ name: 'task-tree', description: (await messages($)).command })
    // Le module peut se recharger alors que le panneau est resté ouvert.
    void refreshIfOpen()
    $.clock.every(REFRESH_EVERY, () => void refreshIfOpen())
    const redrawIfOpen = async () => {
      if (!(await isOpen($))) return
      const now = await $.clock.now()
      await update($, minute, () => Math.floor(now / REDRAW_EVERY))
    }
    $.clock.every(REDRAW_EVERY, () => void redrawIfOpen())
    return started
  })

  on('command.run', { command: 'task-tree' }, async $ => {
    const m = await messages($)
    await $.ui.open({ id: PANE, title: m.title })
    void refresh($)
    return { text: m.opened }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const state = await read($, snapshot)
    const { focus, selected, top, showDone, showPaused, showHidden, showSettings } = await read($, view)
    const reportOf = await read($, reports)
    await read($, minute)
    const now = await $.clock.now()
    const { layout } = state
    const m = CATALOGS[languageOf(layout.language, state.locale)]
    const hub = layout.hub ?? m.hub
    const titleOf = (one: Task) => one.title || m.untitled
    /** Décalage de l'ordinateur à cette date, heure d'été comprise. */
    const offsetAt = (at: number) => (state.zone === null ? null : zoneOffset(state.zone, at)) ?? state.offsetMinutes
    const dateOf = (at: number) => formatDate(at, offsetAt(at), m)
    const offsetNow = offsetAt(now)

    const everything = buildTree(state.tasks.map(one => ({ ...one, title: titleOf(one) })), layout, m.unsorted)
    const concealed = new Set(layout.hidden ?? [])
    const excusedOf = (one: Task) => layout.excused?.[one.key] ?? 0
    const stateOf = (one: Task) => statusOf(one, now, excusedOf(one))
    const isLate = (one: Task) => stateOf(one) === 'late'
    const roots = prune(everything, one => {
      if (concealed.has(one.key) && !showHidden) return false
      const status = stateOf(one)
      return status === 'done' ? showDone : status === 'paused' ? showPaused : true
    })
    const pausedCount = state.tasks.filter(one => stateOf(one) === 'paused' && !concealed.has(one.key)).length
    const concealedCount = state.tasks.filter(one => concealed.has(one.key)).length
    const focused = findNode(roots, focus)
    const task = state.tasks.find(one => one.key === selected)
    const shown = focused ? allTasks(focused) : roots.flatMap(allTasks)
    // Un dossier dont les tâches sont seulement masquées n'est pas vide.
    const whole = findNode(everything, focus)
    const isEmpty = whole !== null && whole.folder.id !== UNSORTED && whole.children.length === 0 && whole.tasks.length === 0
    const late = shown.filter(isLate)
    const running = shown.filter(one => stateOf(one) === 'running')
    // Une demande reste affichée quel que soit le dossier ouvert.
    const pending = state.tasks
      .flatMap(one => {
        const run = pendingRun(one, now)
        return run ? [{ task: one, run }] : []
      })
      .sort((a, b) => b.run.startedAt - a.run.startedAt)
    const labels = layout.folders.map(folder => folder.label)
    const { offset, bodyRows } = e.props.scroll

    if (e.props.placement === 'widget') {
      return <Text>{m.tasks(shown.length)}, {m.summary.running(running.length)}, {m.summary.late(late.length)}{pending.length > 0 ? `, ${m.attention.title(pending.length)}` : ''}</Text>
    }

    const branches: Node[] = focused ? [focused] : roots
    const edge = e.surface === 'desktop' && e.props.placement === 'full' ? EDGE : { x: 0, y: 0 }

    const rhythm = (one: Task) => {
      const upcoming = nextRun(one, now)
      return one.cron ? describeCron(one.cron, m, one.offsetMinutes, offsetNow) : upcoming ? dateOf(upcoming) : m.cron.once
    }
    /** Ce qui sort de l'ordinaire ; rien pour une tâche qui suit son cours. */
    const flag = (one: Task, status: Status) => {
      const run = pendingRun(one, now)
      if (run) return m.attention.ask[run.ask.kind]
      return status === 'active' || status === 'planned' ? '' : m.status[status]
    }
    /** Dernier et prochain passages. */
    const times = (one: Task) => {
      const upcoming = nextRun(one, now)
      return {
        last: one.lastRunAt ? exactly(one.lastRunAt, now, m) : one.cron ? m.neverStarted : '',
        next: upcoming ? exactly(upcoming, now, m) : '',
      }
    }

    /** Icône d'une tâche : sa forme dit où elle tourne. */
    const icon = (origin: Origin | 'any', status: Status, color?: string) => {
      if (e.surface === 'terminal') return <Text color={TONE[status]}>{GLYPH[status]}</Text>
      const { Svg } = $.ui.resolve(e)
      const alt = origin === 'any' ? '' : origin === 'cloud' ? m.legend.cloud : m.legend.local
      return (
        <Box width={2} flexShrink={0} padding={0}>
          <Svg source={taskIcon(origin, status, color)} alt={alt} width={16} height={16} />
        </Box>
      )
    }

    /** Une demande : ce qui est attendu, depuis quand, et le bouton qui ouvre la bonne session. */
    const request = (one: Task, run: NonNullable<ReturnType<typeof pendingRun>>, key: string, title?: string) => (
      <Box justifyContent="space-between" alignItems="center" gap="sm">
        <Box flexDirection="column" flexShrink={1} minWidth={0}>
          {title !== undefined && <Text weight="semibold" maxLines={2}>{title}</Text>}
          <Text size="footnote"><Text color="warning" weight="medium">{m.attention.ask[run.ask.kind]}</Text><Text dimColor>, {exactly(run.startedAt, now, m)}</Text></Text>
          {run.ask.text !== null && <Text size="footnote" maxLines={3}>{run.ask.text}</Text>}
        </Box>
        <Box flexShrink={0}>
          <Button key={key} variant="primary" label={m.actions.openSession} onPress={() => follow($, () => runLink(run))} />
        </Box>
      </Box>
    )

    /** Les demandes, au-dessus de l'arbre : visibles sans le parcourir. */
    const attention = () => (
      <Box key="attention" flexDirection="column" gap="sm" paddingX={2} paddingY={1.2} borderStyle="round" borderColor="warning" backgroundColor={e.surface === 'terminal' ? undefined : AMBER.fill}>
        <Text weight="semibold" color="warning">{m.attention.title(pending.length)}</Text>
        {pending.map(({ task: one, run }) => request(one, run, `attention-${one.key}`, titleOf(one)))}
      </Box>
    )

    const at = (area: Area) => ({ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h }) as const

    /** Petit bouton dessiné, au coin d'une carte. */
    const tool = (key: string, kind: Parameters<typeof toolIcon>[0], label: string, onPress: () => unknown) => {
      if (e.surface === 'terminal') return null
      const { Svg } = $.ui.resolve(e)
      return (
        <Button key={key} plain label={label} onPress={onPress}>
          <Box width={3} height={1.3} padding={0} alignItems="center" justifyContent="center"><Svg source={toolIcon(kind)} alt="" width={15} height={15} /></Box>
        </Button>
      )
    }

    /** Boutons visibles sans survol : la roue crantée, et ceux que l'état de la tâche ajoute. */
    const toolCount = (one: Task) => 1 + (isLate(one) ? 1 : 0) + (concealed.has(one.key) ? 1 : 0)

    const card = (one: Card) => {
      const { task: { key, origin }, color } = one
      const status = stateOf(one.task)
      const isConcealed = concealed.has(key)
      const isQuiet = isConcealed || status === 'paused' || status === 'done'
      const isWaiting = status === 'waiting'
      const tone = TONE[status]
      const { last, next } = times(one.task)
      const note = flag(one.task, status)
      const progress = isQuiet || isWaiting ? null : progressOf(one.task, now)
      const surface = isWaiting ? AMBER.fill : 'userMessageBackground'
      return (
        <Box key={`card-${key}`} {...at(one)}>
          <Button key={`task-${key}`} plain label={`${one.title}, ${m.status[status]}, ${origin === 'cloud' ? m.details.cloud : m.details.local}`} onPress={() => openTask($, one.task, offset)}>
            <Box
              width={one.w} height={one.h} alignItems="center" gap={1.2} paddingX={1.4} paddingY={0}
              borderStyle="round" borderColor={tone ?? 'promptBorder'} borderDimColor={tone === undefined} backgroundColor={surface}
              hover={{ borderColor: tone ?? color, backgroundColor: isWaiting ? AMBER.hover : 'userMessageBackgroundHover' }}
            >
              <Box width={3.6} height={1.5} flexShrink={0} alignItems="center" justifyContent="center" padding={0} borderStyle="single" borderColor={`${color}00`} backgroundColor={`${color}${isQuiet ? '14' : '24'}`}>
                {icon(origin, status, color)}
              </Box>
              <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
                <Box paddingRight={TOOL_WIDTH * toolCount(one.task)}><Text size="body" weight="semibold" dimColor={isQuiet} maxLines={one.lines}>{one.title}</Text></Box>
                <Box justifyContent="space-between" gap={1}>
                  <Text size="caption" dimColor wrap="truncate">{rhythm(one.task)}</Text>
                  {note !== '' && <Box flexShrink={0}><Text size="caption" weight="medium" color={tone} dimColor={tone === undefined}>{note}</Text></Box>}
                </Box>
                <Box flexDirection={one.isStacked ? 'column' : 'row'} justifyContent="space-between" columnGap={1} rowGap={0}>
                  {(last !== '' || !one.isStacked) && <Text size="caption" dimColor wrap="truncate">{last}</Text>}
                  {next !== '' && <Text size="caption" weight="medium" dimColor={isQuiet} wrap="truncate">{next}</Text>}
                </Box>
              </Box>
            </Box>
          </Button>
          {progress !== null && (
            <Box position="absolute" left={1.6} right={1.6} bottom={0} height={STROKE} padding={0}>
              <Box width={`${Math.max(1, Math.round(progress * 100))}%`} height={STROKE} padding={0} backgroundColor={color} />
            </Box>
          )}
          <Box position="absolute" top={0.25} right={0.8} alignItems="center" gap={0}>
            <Box {...(isConcealed ? {} : { display: 'none', hover: { display: 'flex' } } as const)} backgroundColor={isWaiting ? undefined : 'userMessageBackgroundHover'}>
              {isConcealed
                ? tool(`restore-${key}`, 'show', m.actions.restore, () => setConcealed($, key, false))
                : tool(`conceal-${key}`, 'hide', m.actions.conceal, () => setConcealed($, key, true))}
            </Box>
            {status === 'late' && tool(`excuse-${key}`, 'excuse', m.actions.excuse, () => saveLayout($, excuse(key, missedRun(one.task, now))))}
            {tool(`configure-${key}`, 'configure', m.actions.configure, () => follow($, () => taskLink(one.task)))}
          </Box>
        </Box>
      )
    }

    /** Un coude : le coin bas d'un cadre arrondi plus grand que la zone, dont le reste ne dépasse pas. */
    const elbow = ({ from, to, color }: Wire) => {
      const isMirrored = to.x < from.x
      const [width, height] = [Math.abs(to.x - from.x), to.y - from.y + STROKE / 2]
      return (
        <Box {...at({ x: Math.min(from.x, to.x), y: from.y, w: width, h: height })} overflow="hidden">
          <Box position="absolute" bottom={0} {...(isMirrored ? { right: 0 } : { left: 0 })} width={width + 6} height={height + 3} padding={0} borderStyle="bold" borderColor={color} />
        </Box>
      )
    }

    /** L'arbre de l'app : les liaisons dessous, et de vrais boutons par-dessus. */
    const chart = () => {
      if (e.surface === 'terminal') return null
      const timesLength = (one: Task) => {
        const { last, next } = times(one)
        return last.length + next.length
      }
      const map = layMap(branches, e.props.bodyColumns - 2 * edge.x, { labels, hub, timesLength, toolCount })
      const { Svg } = $.ui.resolve(e)
      return (
        <Box alignSelf="center" flexShrink={0} width={map.w} height={map.h}>
          {map.wires.filter(one => one.kind === 'elbow').map(elbow)}
          {drawings(map).map(({ key, area, source }) => (
            <Box key={key} {...at(area)} flexDirection="column" padding={0}><Svg source={source} alt="" /></Box>
          ))}
          <Box {...at(map.hub)}>
            <Button key="hub" plain label={focused ? `${hub}, ${m.actions.showAll}` : hub} onPress={() => change($, { focus: null })}>
              <Box width={map.hub.w} height={map.hub.h} flexDirection="column" alignItems="center" justifyContent="center" padding={0} borderStyle="round" borderColor="text" backgroundColor="text">
                <Text size="heading" weight="semibold" color="inverseText" wrap="truncate">{hub}</Text>
                <Text size="caption" color="inverseText">{focused ? m.actions.showAll : m.tasks(shown.length)}</Text>
              </Box>
            </Button>
          </Box>
          {map.headings.map(one => (
            <Box key={`heading-${one.node.folder.id}`} {...at(one)}>
              <Button key={`folder-${one.node.folder.id}`} plain label={m.folder.describe(one.node.folder.label, one.count)} onPress={() => change($, { focus: focus === one.node.folder.id ? null : one.node.folder.id })}>
                <Box
                  width={one.w} height={one.h} alignItems="center" justifyContent="center" gap={1} padding={0}
                  borderStyle="round" borderColor={`${one.color}80`} backgroundColor={`${one.color}24`} hover={{ borderColor: one.color, backgroundColor: `${one.color}40` }}
                >
                  <Text weight="semibold" wrap="truncate">{one.node.folder.label}</Text>
                  <Text size="caption" weight="medium" color={one.color}>{one.count}</Text>
                </Box>
              </Button>
            </Box>
          ))}
          {map.cards.map(card)}
        </Box>
      )
    }

    /** Le même arbre en lignes, là où les cartes ne se dessinent pas. */
    const outline = (node: Node): RenderElement => (
      <Box flexDirection="column">
        <Button key={`folder-${node.folder.id}`} plain onPress={() => change($, { focus: focus === node.folder.id ? null : node.folder.id })}>
          <Text bold color={node.color}>{node.folder.label}</Text> <Text dimColor>{allTasks(node).length}</Text>
        </Button>
        <Box flexDirection="column" paddingLeft={2}>
          {node.tasks.map(one => {
            const status = stateOf(one)
            return (
              <Button key={`task-${one.key}`} plain onPress={() => openTask($, one, offset)}>
                <Text color={TONE[status]}>{GLYPH[status]}</Text> <Text bold>{shortTitle(one.title, labels)}</Text> <Text dimColor>{[rhythm(one), ...Object.values(times(one)), one.origin === 'cloud' ? m.legend.cloud : m.legend.local].filter(part => part !== '').join(', ')}</Text>
              </Button>
            )
          })}
          {node.children.map(outline)}
        </Box>
      </Box>
    )

    const fact = (label: string, value: string, detail: string) => (
      <Box flexDirection="column" flexGrow={1}>
        <Text size="caption" dimColor>{label}</Text>
        <Text weight="medium">{value}</Text>
        {detail !== '' && <Text size="caption" dimColor>{detail}</Text>}
      </Box>
    )

    const picker = (one: Task) => {
      const place = folderOf(one, layout)
      const options = [
        ...(place === UNSORTED ? [{ value: UNSORTED, label: m.unsorted }] : []),
        ...layout.folders.map(folder => {
          const parent = layout.folders.find(candidate => candidate.id === folder.parent)
          return { value: folder.id, label: parent ? `${parent.label} / ${folder.label}` : folder.label }
        }),
      ]
      if (options.length === 0) return null
      const { Select } = $.ui.resolve(e)
      return (
        <Select
          key={`move-${one.key}`}
          label={m.details.moveTo}
          options={options}
          value={place}
          onSelect={value => {
            if (value !== UNSORTED) void saveLayout($, assign(one.key, value))
          }}
        />
      )
    }

    const details = (one: Task) => {
      const upcoming = nextRun(one, now)
      const status = stateOf(one)
      const home = findNode(everything, folderOf(one, layout))
      const waiting = pendingRun(one, now)
      const missed = missedRun(one, now)
      const report = reportOf[one.key]
      const runs = report && report.runs.length > 0 ? report.runs : one.runs
      const isLoading = report?.isLoading ?? false
      const missing = (run: Run) => (isLoading ? m.details.readingReport : run.status === 'running' ? m.details.runInProgress : m.details.noReport)
      const story = (run: Run) => (run.note === 'silent' ? m.details.silent : run.note === 'error' ? m.details.blocked(run.summary ?? '') : run.summary ?? missing(run))
      return (
        <Box flexDirection="column" gap="md">
          <Box flexDirection="column" gap="xs">
            <Box justifyContent="space-between" alignItems="center" gap="sm">
              <Box alignItems="center" gap={1}>
                {icon(one.origin, status, home?.color)}
                <Text size="footnote" dimColor>{home?.folder.label ?? m.unsorted}, {one.origin === 'cloud' ? m.details.cloud : m.details.local}</Text>
              </Box>
              <Button key="close" label={m.actions.close} onPress={() => change($, { selected: null })} />
            </Box>
            <Text size="title" weight="semibold">{titleOf(one)}</Text>
            {!waiting && <Text color={TONE[status]} dimColor={TONE[status] === undefined}>{m.status[status]}</Text>}
          </Box>
          {waiting && (
            <Box flexDirection="column" paddingX={2} paddingY={1.2} borderStyle="round" borderColor="warning" backgroundColor={e.surface === 'terminal' ? undefined : AMBER.fill}>
              {request(one, waiting, 'answer')}
            </Box>
          )}
          {missed !== null && (status === 'late' || (status === 'active' && excusedOf(one) >= missed)) && (
            <Box
              justifyContent="space-between" alignItems="center" flexWrap="wrap" gap="sm" paddingX={2} paddingY={1}
              borderStyle="round" borderColor={status === 'late' ? 'error' : 'promptBorder'}
            >
              <Text dimColor={status !== 'late'}>{status === 'late' ? m.details.missed(dateOf(missed)) : m.details.excused(dateOf(missed))}</Text>
              {status === 'late'
                ? <Button key="excuse" label={m.actions.excuse} onPress={() => saveLayout($, excuse(one.key, missed))} />
                : <Button key="accuse" label={m.actions.accuse} onPress={() => saveLayout($, excuse(one.key, null))} />}
            </Box>
          )}
          <Box gap="md" flexWrap="wrap">
            {fact(m.details.repeats, one.cron ? describeCron(one.cron, m, one.offsetMinutes, offsetNow) : m.cron.once, '')}
            {fact(m.details.lastStart, one.lastRunAt ? exactly(one.lastRunAt, now, m, 'full') : m.details.none, one.lastRunAt ? dateOf(one.lastRunAt) : '')}
            {fact(m.details.next, upcoming ? exactly(upcoming, now, m, 'full') : m.details.noNext, upcoming ? dateOf(upcoming) : '')}
          </Box>
          <Box gap="xs" flexWrap="wrap">
            <Button key="open" variant={waiting ? 'secondary' : 'primary'} label={m.actions.openTask} onPress={() => follow($, () => taskLink(one))} />
            <Button key="conceal" label={concealed.has(one.key) ? m.actions.restore : m.actions.conceal} onPress={() => setConcealed($, one.key, !concealed.has(one.key))} />
          </Box>
          <Box flexDirection="column" gap="sm">
            <Text weight="semibold">{isLoading ? m.details.runsLoading : m.details.runs}</Text>
            {report?.error && <Text color="error">{m.failures.report(explain(m, report.error))}</Text>}
            {runs.length === 0 && <Text dimColor>{m.details.noRuns}</Text>}
            {runs.map(run => (
              <Box flexDirection="column">
                <Box justifyContent="space-between" alignItems="center" gap="sm">
                  <Text>
                    <Text weight="medium" color={RUN_TONE[run.status]}>{RUN_GLYPH[run.status]} {m.run[run.status]}</Text> <Text size="footnote" dimColor>{dateOf(run.startedAt)}</Text>
                  </Text>
                  <Button key={`run-${run.sessionId}-${run.startedAt}`} plain dimColor label={m.actions.openRun} onPress={() => follow($, () => runLink(run))} />
                </Box>
                <Text size="footnote" dimColor={run.summary === null} maxLines={4}>{story(run)}</Text>
              </Box>
            ))}
            {one.origin === 'cloud' && !one.isPersistent && runs.length < 5 && (
              <Text size="caption" dimColor>{m.details.cloudHistory}</Text>
            )}
          </Box>
          {one.summary !== '' && (
            <Box flexDirection="column">
              <Text weight="semibold">{m.details.prompt}</Text>
              <Text size="footnote" dimColor maxLines={4}>{one.summary}</Text>
            </Box>
          )}
          {picker(one)}
        </Box>
      )
    }

    if (task && e.surface !== 'desktop') return details(task)

    /** La fiche par-dessus l'arbre ; un clic à côté la ferme. */
    const modal = (one: Task) => {
      const width = Math.min(72, Math.max(30, e.props.bodyColumns - 4))
      return (
        <Box position="absolute" top={0} left={0} right={0} bottom={0} flexDirection="column">
          <Box position="absolute" top={0} left={0} right={0} bottom={0} flexDirection="column" overflow="hidden">
            <Button key="veil" plain label={m.actions.closeDetails} onPress={() => change($, { selected: null })}>
              <Box width="100%" height={2000} backgroundColor={VEIL} />
            </Button>
          </Box>
          <Box
            position="absolute" top={top + 1} left={Math.max(0, (e.props.bodyColumns - width) / 2)} width={width} flexDirection="column"
            paddingX={3} paddingY={2.4} borderStyle="round" borderColor="promptBorder" backgroundColor="composerSidebarBackground"
          >
            {details(one)}
          </Box>
        </Box>
      )
    }

    /** Un clic applique la couleur au dossier, et à ses sous-dossiers qui n'ont pas la leur. */
    const palette = ({ folder }: Node) => (
      <Box alignItems="center" flexWrap="wrap" gap="xs">
        <Text dimColor>{m.folder.color}</Text>
        {PALETTE.map(({ value, name }) => (
          <Button key={`color-${value}`} plain label={value === folder.color ? m.folder.currentColor(m.colors[name]) : m.colors[name]} onPress={() => saveLayout($, paint(folder.id, value))}>
            <Box
              key={`swatch-${value}`} width={3} height={1.2} padding={0} borderStyle="bold" backgroundColor={value}
              borderColor={value === folder.color ? 'text' : value} hover={{ borderColor: 'text' }}
            />
          </Button>
        ))}
        {folder.color !== undefined && (
          <Button key="color-auto" plain dimColor label={folder.parent === null ? m.folder.autoColor : m.folder.parentColor} onPress={() => saveLayout($, paint(folder.id, null))} />
        )}
      </Box>
    )

    const newFolder = () => {
      const { Input } = $.ui.resolve(e)
      return (
        <Input
          key="new-folder"
          label={focused && focused.folder.id !== UNSORTED ? m.folder.createIn(focused.folder.label) : m.folder.create}
          placeholder={m.folder.name}
          submitLabel={m.folder.submit}
          onSubmit={value => {
            if (value.trim() !== '') void createFolder($, value.trim(), focused && focused.folder.id !== UNSORTED ? focused.folder.id : null)
          }}
        />
      )
    }

    /** Le nom vidé revient à celui de la langue. */
    const settings = () => {
      const { Input, Select } = $.ui.resolve(e)
      return (
        <Box flexWrap="wrap" alignItems="center" gap="md">
          <Input key="hub-name" label={m.settings.hub} placeholder={m.hub} value={layout.hub ?? ''} submitLabel={m.settings.hubSubmit} onSubmit={value => void saveLayout($, rename(value))} />
          <Select
            key="language"
            label={m.settings.language}
            options={[{ value: 'auto', label: m.settings.auto }, ...LANGUAGES.map(code => ({ value: code, label: CATALOGS[code].name }))]}
            value={layout.language ?? 'auto'}
            onSelect={value => void saveLayout($, speak(value)).then(() => rememberLanguage($))}
          />
        </Box>
      )
    }

    /** Le gris n'est expliqué que lorsqu'il est à l'écran. */
    const legend = () => {
      const entries: [Status, string][] = [
        ['active', m.legend.active],
        ['planned', m.legend.planned],
        ...(pending.length > 0 ? [['waiting', m.legend.waiting] as [Status, string]] : []),
        ['running', m.legend.running],
        ['late', m.legend.late],
        ...(showPaused ? [['paused', m.legend.paused] as [Status, string]] : []),
        ...(showDone ? [['done', m.legend.done] as [Status, string]] : []),
      ]
      return (
        <Box key="legend" flexWrap="wrap" alignItems="center" gap="md">
          {e.surface === 'desktop' && (['cloud', 'local'] as const).map(origin => (
            <Box alignItems="center" gap={1}>
              {icon(origin, 'active')}
              <Text size="caption" dimColor>{m.legend[origin]}</Text>
            </Box>
          ))}
          {entries.map(([status, label]) => (
            <Box alignItems="center" gap={1}>
              {icon('any', status)}
              <Text size="caption" dimColor>{label}</Text>
            </Box>
          ))}
          {e.surface === 'desktop' && (
            <Box key="legend-progress" alignItems="center" gap={1}>
              <Box width={5} height={STROKE} padding={0} backgroundColor="promptBorder">
                <Box width="60%" height={STROKE} padding={0} backgroundColor="inactive" />
              </Box>
              <Text size="caption" dimColor>{m.legend.progress}</Text>
            </Box>
          )}
          <Text size="caption" dimColor>{m.legend.color}</Text>
        </Box>
      )
    }

    /** Un compte à surveiller, en pastille. */
    const chip = (label: string, tone: 'success' | 'error') => (
      <Box alignItems="center" paddingX={1.2} paddingY={0.2} borderStyle="round" borderColor={tone} borderDimColor>
        <Text size="caption" weight="medium" color={tone}>{label}</Text>
      </Box>
    )

    const page = (
      <Box flexDirection="column" gap="md">
        <Box justifyContent="space-between" alignItems="center" flexWrap="wrap" gap="sm">
          <Box alignItems="center" flexWrap="wrap" gap="xs">
            <Text size="heading" weight="semibold">{m.tasks(shown.length)}</Text>
            {running.length > 0 && chip(m.summary.running(running.length), 'success')}
            {late.length > 0 && chip(m.summary.late(late.length), 'error')}
            {state.readAt !== null && <Text size="caption" dimColor>{m.summary.readAt(relative(state.readAt, now, m))}</Text>}
          </Box>
          <Box gap="xs" flexWrap="wrap">
            {isEmpty && focused && <Button key="remove" label={m.actions.removeFolder} onPress={() => dropFolder($, focused.folder)} />}
            {focused && <Button key="back" label={m.actions.showAll} onPress={() => change($, { focus: null })} />}
            {pausedCount > 0 && (
              <Button key="paused" label={showPaused ? m.actions.hidePaused : m.actions.showPaused(pausedCount)} onPress={() => change($, { showPaused: !showPaused })} />
            )}
            {concealedCount > 0 && (
              <Button key="hidden" label={showHidden ? m.actions.hideHidden : m.actions.showHidden(concealedCount)} onPress={() => change($, { showHidden: !showHidden })} />
            )}
            <Button key="done" label={showDone ? m.actions.hideDone : m.actions.showDone} onPress={() => change($, { showDone: !showDone })} />
            {e.props.placement !== 'full' && <Button key="expand" label={m.actions.expand} onPress={() => expand($, m.title)} />}
            <Button key="settings" label={showSettings ? m.actions.hideSettings : m.actions.settings} onPress={() => change($, { showSettings: !showSettings })} />
            <Button key="refresh" label={state.isLoading ? m.actions.loading : m.actions.refresh} onPress={() => refresh($)} />
          </Box>
        </Box>
        {state.errors.map(failure => <Text color="error">{failure.source === 'other' ? explain(m, failure.reason) : m.failures[failure.source](explain(m, failure.reason))}</Text>)}
        {pending.length > 0 && attention()}
        {showSettings && settings()}
        {focused && focused.folder.id !== UNSORTED && palette(focused)}
        {shown.length === 0 && <Text dimColor>{state.isLoading ? m.loadingTasks : focused ? m.folder.empty : m.noTasks}</Text>}
        {branches.length > 0 && (e.surface === 'desktop' ? chart() : <Box flexDirection="column" gap="sm">{branches.map(outline)}</Box>)}
        {newFolder()}
        {legend()}
      </Box>
    )
    if (e.surface !== 'desktop') return page
    return (
      <Box flexDirection="column" minHeight={task ? top + bodyRows : undefined}>
        <Box flexDirection="column" paddingX={edge.x} paddingY={edge.y}>{page}</Box>
        {task && modal(task)}
      </Box>
    )
  })
}
