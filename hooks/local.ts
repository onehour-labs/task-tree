import type { Run, RunStatus, Task } from '../types'

export type Json = Record<string, unknown>
/** Exécution d'une tâche locale ; `cliSessionId` sert à savoir si elle tourne encore. */
export type Session = { cliSessionId: string; run: Run }

/** Au-delà, une session restée « occupée » a sans doute été coupée. */
const STALE = 12 * 3_600_000

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const record = (value: unknown): Json => (typeof value === 'object' && value !== null ? (value as Json) : {})
const millis = (value: unknown): number | null => {
  const at = typeof value === 'number' ? value : Date.parse(text(value))
  return Number.isNaN(at) ? null : at
}

/** Tâche planifiée qui a lancé une session, lue dans la fin de son fichier. */
export const ownerOf = (tail: string): string | null => /"scheduledTaskId":\s*"([^"\\]+)"/.exec(tail)?.[1] ?? null

/** Date de création d'une session, lue dans le début de son fichier. */
export const createdAtOf = (head: string): number => Number(/"createdAt":\s*(\d+)/.exec(head)?.[1] ?? 0)

/** Première ligne de la consigne, telle que l'app la range en tête de son fichier. */
export const descriptionOf = (head: string): string => (/^description: (.*)$/m.exec(head)?.[1] ?? '').trim().replace(/^["']+|["']+$/g, '')

export const localeOf = (head: string): string | null => /"locale":\s*"([\w-]+)"/.exec(head)?.[1] ?? null

/** Session de Claude Code au travail en ce moment ; `null` si elle attend. */
export const busyId = (content: string, now: number): string | null => {
  const state = record(JSON.parse(content))
  return state.status === 'busy' && now - (millis(state.statusUpdatedAt) ?? now) < STALE ? text(state.sessionId) : null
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

const titleOf = (id: string) => {
  const words = id.replace(/-/g, ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Une ligne du registre de l'app. */
export type Entry = { id: string; filePath: string; raw: Json }

export const parseRegistry = (content: string): Entry[] => {
  const { scheduledTasks } = JSON.parse(content) as { scheduledTasks?: Json[] }
  return (scheduledTasks ?? []).map(raw => ({ id: text(raw.id), filePath: text(raw.filePath), raw }))
}

type Context = { home: string; offsetMinutes: number; sessions: readonly Session[]; busy: ReadonlySet<string>; description: string }

/** Traduit une tâche locale. */
export const toLocalTask = ({ id, raw }: Entry, { home, offsetMinutes, sessions, busy, description }: Context): Task => {
  const isEnabled = raw.enabled === true
  const runs = sessions.map(({ cliSessionId, run }): Run => (busy.has(cliSessionId) ? { ...run, status: 'running' } : run))
  return {
    key: `local:${id}`,
    origin: 'local',
    title: text(raw.displayName) || titleOf(id),
    cron: text(raw.cronExpression) || null,
    offsetMinutes,
    isEnabled,
    isReminder: false,
    createdAt: millis(raw.createdAt),
    lastRunAt: millis(raw.lastRunAt),
    nextRunAt: isEnabled ? millis(raw.fireAt) : null,
    runs,
    isPersistent: false,
    isRunning: runs.some(run => run.status === 'running'),
    summary: description.slice(0, 400),
    source: text(raw.cwd).replace(home, '~'),
  }
}
