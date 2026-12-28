import type { EngineInterface, FsEntry } from 'claude-code'

import type { Layout, Run, RunStatus, Snapshot, Task } from '../types'
import { zoneOffset } from './cloud'
import { loadLayout } from './layout'
import { MAX_RUNS } from './log'

type Json = Record<string, unknown>
type Disk = Pick<EngineInterface, 'fs'>
/** Exécution d'une tâche locale ; `cliSessionId` sert à savoir si elle tourne encore. */
type Session = { cliSessionId: string; run: Run }
export type LocalRead = Pick<Snapshot, 'tasks' | 'locale' | 'zone' | 'offsetMinutes'> & { layout: Layout; errors: string[] }

/** L'app écrit l'identifiant de la tâche dans les derniers Kio du fichier, et la date de création au début. */
const TAIL = 32_768
const HEAD = 4_096
const BATCH = 24
const HOUR = 3_600_000
/** Au-delà, une session restée « occupée » a sans doute été coupée. */
const STALE = 12 * HOUR

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const record = (value: unknown): Json => (typeof value === 'object' && value !== null ? (value as Json) : {})
const millis = (value: unknown): number | null => {
  const at = typeof value === 'number' ? value : Date.parse(text(value))
  return Number.isNaN(at) ? null : at
}

/** Les fichiers de session sont lourds et changent peu : seuls les nouveaux ou les modifiés sont relus. */
const owners = new Map<string, { stamp: string; task: string | null; createdAt: number }>()
const sessions = new Map<string, { stamp: string; session: Session }>()

const inBatches = async <In, Out>(items: readonly In[], work: (item: In) => Promise<Out>): Promise<PromiseSettledResult<Out>[]> => {
  const done: PromiseSettledResult<Out>[] = []
  for (let from = 0; from < items.length; from += BATCH) {
    done.push(...(await Promise.allSettled(items.slice(from, from + BATCH).map(work))))
  }
  return done
}

type SessionFile = { path: string; stamp: string; size: number }

async function ownerOf($: Disk, { path, stamp, size }: SessionFile) {
  const known = owners.get(path)
  // Une session garde sa tâche ; une session sans tâche peut encore être en cours d'écriture.
  if (known && (known.task !== null || known.stamp === stamp)) return known
  const tail = await $.fs.read(path, { offset: Math.max(0, size - TAIL), length: TAIL })
  const task = /"scheduledTaskId":\s*"([^"\\]+)"/.exec(tail)?.[1] ?? null
  const head = task === null ? '' : await $.fs.read(path, { offset: 0, length: HEAD })
  const found = { stamp, task, createdAt: Number(/"createdAt":\s*(\d+)/.exec(head)?.[1] ?? 0) }
  owners.set(path, found)
  return found
}

const RESULTS: Record<string, RunStatus> = {
  completed: 'done',
  // Le travail est fait et attend une relecture.
  review_ready: 'done',
  blocked: 'blocked',
}

export const toSession = (raw: Json): Session => {
  const turn = record(raw.postTurnSummary)
  const failure = raw.error ? String(raw.error) : ''
  const summary = text(record(raw.turnWrapUp).description) || text(turn.status_detail) || failure
  return {
    cliSessionId: text(raw.cliSessionId),
    run: {
      sessionId: text(raw.sessionId),
      startedAt: millis(raw.createdAt) ?? 0,
      status: failure ? 'failed' : RESULTS[text(turn.status_category)] ?? 'unknown',
      summary: summary === '' ? null : summary.slice(0, 600),
    },
  }
}

async function readSession($: Disk, { path, stamp }: SessionFile): Promise<Session> {
  const known = sessions.get(path)
  if (known?.stamp === stamp) return known.session
  const session = toSession(JSON.parse(await $.fs.read(path)) as Json)
  sessions.set(path, { stamp, session })
  return session
}

/** Dernières sessions de chaque tâche, la plus récente d'abord. */
async function readRuns($: Disk, files: readonly SessionFile[], errors: string[]): Promise<Map<string, Session[]>> {
  const byTask = new Map<string, { file: SessionFile; createdAt: number }[]>()
  let unreadable = 0
  const found = await inBatches(files, async file => ({ file, ...(await ownerOf($, file)) }))
  for (const answer of found) {
    if (answer.status === 'rejected') unreadable += 1
    else if (answer.value.task !== null) byTask.set(answer.value.task, [...(byTask.get(answer.value.task) ?? []), answer.value])
  }
  const runs = new Map<string, Session[]>()
  for (const [task, all] of byTask) {
    const latest = all.sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_RUNS)
    const read = await inBatches(latest, ({ file }) => readSession($, file))
    unreadable += read.filter(answer => answer.status === 'rejected').length
    runs.set(task, read.flatMap(answer => (answer.status === 'fulfilled' ? [answer.value] : [])))
  }
  if (unreadable > 0) errors.push(`sessions-unreadable: ${unreadable}`)
  return runs
}

/** Sessions de Claude Code au travail en ce moment. */
async function readBusy($: Disk, home: string, now: number): Promise<Set<string>> {
  const folder = `${home}/.claude/sessions`
  const entries = await $.fs.list(folder).catch(() => [] as FsEntry[])
  const states = await inBatches(entries.filter(entry => /^\d+\.json$/.test(entry.name)), async entry => record(JSON.parse(await $.fs.read(`${folder}/${entry.name}`))))
  return new Set(states.flatMap(state => {
    if (state.status === 'rejected' || state.value.status !== 'busy') return []
    return now - (millis(state.value.statusUpdatedAt) ?? now) < STALE ? [text(state.value.sessionId)] : []
  }))
}

/** Première phrase de la consigne, telle que l'app la range en tête de son fichier. */
async function describe($: Disk, path: string): Promise<string> {
  const head = path === '' ? '' : await $.fs.read(path, { offset: 0, length: HEAD }).catch(() => '')
  return (/^description: (.*)$/m.exec(head)?.[1] ?? '').trim().replace(/^["']+|["']+$/g, '')
}

/** Langue de l'app. Le reste de ce fichier ne regarde pas le panneau : seul son début est lu. */
async function readLocale($: Disk, app: string): Promise<string | null> {
  const head = await $.fs.read(`${app}/config.json`, { offset: 0, length: 128 }).catch(() => '')
  return /"locale":\s*"([\w-]+)"/.exec(head)?.[1] ?? null
}

/** Fuseau de l'ordinateur, par son nom, pour dater juste malgré l'heure d'été. */
async function readZone($: Disk): Promise<string | null> {
  const stat = await $.fs.stat('/etc/localtime', { resolve: true }).catch(() => null)
  return stat?.realPath?.split('/zoneinfo/')[1] ?? null
}

const titleOf = (id: string) => {
  const words = id.replace(/-/g, ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Dossiers de sessions de l'app : un par compte et organisation. */
async function listStores($: Disk, root: string): Promise<{ path: string; entries: FsEntry[] }[]> {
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

/** Lit les tâches planifiées que l'app garde sur ce Mac. Rien n'y est jamais écrit. */
export async function readLocal($: EngineInterface, now: number): Promise<LocalRead> {
  const errors: string[] = []
  const home = await $.env.get('HOME')
  if (!home) throw new Error('app-not-found')
  const app = `${home}/Library/Application Support/Claude`
  const stores = await listStores($, `${app}/claude-code-sessions`)
  // Sans registre, il n'y a simplement pas de tâche locale ; sans le dossier de l'app, il y a un problème.
  if (stores.length === 0 && !(await $.fs.exists(app))) errors.push('app-not-found')
  const registries = stores.filter(store => store.entries.some(entry => entry.name === 'scheduled-tasks.json'))
  const files = registries.length === 0 ? [] : stores.flatMap(({ path, entries }) =>
    entries.filter(entry => /^local_.*\.json$/.test(entry.name)).map(entry => ({ path: `${path}/${entry.name}`, stamp: `${entry.mtimeMs}:${entry.size}`, size: entry.size })))

  const [layout, locale, zone, busy, runsOf] = await Promise.all([loadLayout($), readLocale($, app), readZone($), readBusy($, home, now), readRuns($, files, errors)])
  const offsetMinutes = (zone === null ? null : zoneOffset(zone, now)) ?? -new Date(now).getTimezoneOffset()
  const tasks: Task[] = []
  for (const { path } of registries) {
    const { scheduledTasks } = JSON.parse(await $.fs.read(`${path}/scheduled-tasks.json`)) as { scheduledTasks?: Json[] }
    for (const entry of scheduledTasks ?? []) {
      const id = text(entry.id)
      const isEnabled = entry.enabled === true
      const runs = (runsOf.get(id) ?? []).map(({ cliSessionId, run }): Run => (busy.has(cliSessionId) ? { ...run, status: 'running' } : run))
      tasks.push({
        key: `local:${id}`,
        origin: 'local',
        title: text(entry.displayName) || titleOf(id),
        cron: text(entry.cronExpression) || null,
        offsetMinutes,
        isEnabled,
        isReminder: false,
        createdAt: millis(entry.createdAt),
        lastRunAt: millis(entry.lastRunAt),
        nextRunAt: isEnabled ? millis(entry.fireAt) : null,
        runs,
        isPersistent: false,
        isRunning: runs.some(run => run.status === 'running'),
        summary: (await describe($, text(entry.filePath))).slice(0, 400),
        source: text(entry.cwd).replace(home, '~'),
      })
    }
  }
  return { tasks, layout, errors, locale, zone, offsetMinutes }
}
