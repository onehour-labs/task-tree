import type { Ask, Run, RunStatus, Task } from '../types'

export type Json = Record<string, unknown>
/** Exécution d'une tâche locale ; `cliSessionId` sert à savoir si elle tourne encore. */
export type Session = { cliSessionId: string; run: Run }

/** Au-delà, une session restée « occupée » a sans doute été coupée. */
const STALE = 12 * 3_600_000
const MAX_ASK = 300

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

/** Session de Claude Code ouverte : au travail (`busy`), ou arrêtée sur une demande à la personne. */
export type Live = { id: string; state: 'busy' | 'question' | 'permission' }

/** État d'une session ouverte ; `null` si elle ne fait rien et n'attend rien. */
export const liveOf = (content: string, now: number): Live | null => {
  const { sessionId, status, statusUpdatedAt, waitingFor } = record(JSON.parse(content))
  const id = text(sessionId)
  if (status === 'waiting') return { id, state: waitingFor === 'permission prompt' || waitingFor === 'sandbox request' ? 'permission' : 'question' }
  return status === 'busy' && now - (millis(statusUpdatedAt) ?? now) < STALE ? { id, state: 'busy' } : null
}

const RESULTS: Record<string, RunStatus> = {
  completed: 'done',
  // Le travail est fait et attend une relecture.
  review_ready: 'done',
  blocked: 'blocked',
}

/** Demande laissée par une session à la fin de son tour. Archivée, elle est considérée comme traitée. */
const askOf = (raw: Json, turn: Json, failure: string): Ask | null => {
  if (raw.isArchived === true) return null
  if (failure !== '') return { kind: 'failure', text: failure.slice(0, MAX_ASK) }
  const needs = text(turn.needs_action).trim()
  if (needs === '' && turn.asks_user !== true && turn.status_category !== 'blocked') return null
  return { kind: 'question', text: (needs || text(turn.status_detail)).slice(0, MAX_ASK) || null }
}

export const toSession = (raw: Json): Session => {
  const turn = record(raw.postTurnSummary)
  const failure = raw.error ? String(raw.error) : ''
  const summary = text(record(raw.turnWrapUp).description) || text(turn.status_detail) || failure
  const ask = askOf(raw, turn, failure)
  return {
    cliSessionId: text(raw.cliSessionId),
    run: {
      sessionId: text(raw.sessionId),
      startedAt: millis(raw.createdAt) ?? 0,
      status: failure ? 'failed' : RESULTS[text(turn.status_category)] ?? 'unknown',
      summary: summary === '' ? null : summary.slice(0, 600),
      ...(ask ? { ask } : {}),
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

type Context = { home: string; offsetMinutes: number; sessions: readonly Session[]; live: ReadonlyMap<string, Live['state']>; description: string }

/** Traduit une tâche locale. */
export const toLocalTask = ({ id, raw }: Entry, { home, offsetMinutes, sessions, live, description }: Context): Task => {
  const isEnabled = raw.enabled === true
  const runs = sessions.map(({ cliSessionId, run }): Run => {
    const state = live.get(cliSessionId)
    if (state === undefined) return run
    // Au travail, la session a déjà reçu sa réponse : sa demande précédente ne compte plus.
    return state === 'busy' ? { ...run, status: 'running', ask: undefined } : { ...run, status: 'blocked', ask: { kind: state, text: null } }
  })
  return {
    key: `local:${id}`,
    origin: 'local',
    title: text(raw.displayName) || titleOf(id),
    cron: text(raw.cronExpression) || null,
    offsetMinutes,
    isEnabled,
    isReminder: false,
    createdAt: millis(raw.createdAt),
    rescheduledAt: millis(raw.missedRunScanFloor),
    lastRunAt: millis(raw.lastRunAt),
    nextRunAt: isEnabled ? millis(raw.fireAt) : null,
    runs,
    isPersistent: false,
    isRunning: runs.some(run => run.status === 'running'),
    summary: description.slice(0, 400),
    source: text(raw.cwd).replace(home, '~'),
  }
}
