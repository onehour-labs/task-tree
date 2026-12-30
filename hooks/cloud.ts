import type { Run, Task } from '../types'
import { splitCron } from './model'

type Json = Record<string, unknown>

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const millis = (value: unknown): number | null => {
  const at = Date.parse(text(value))
  return Number.isNaN(at) ? null : at
}

/** Décalage d'un fuseau à l'instant donné ; `null` s'il est inconnu. */
export const zoneOffset = (zone: string | null, now: number): number | null => {
  if (zone === null || zone === 'UTC') return 0
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    }).formatToParts(new Date(now))
    const get = (type: string) => Number(parts.find(part => part.type === type)?.value)
    const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))
    // Les secondes ne sont pas dans `local` : sans les retirer aussi de `now`, l'écart perd une minute.
    return local / 60_000 - Math.floor(now / 60_000)
  } catch {
    return null
  }
}

/** Dernier départ connu : le statut dit seulement si la session a pu démarrer. */
const lastFire = (raw: Json): Run[] => {
  const last = (raw.last_run ?? {}) as Json
  const startedAt = millis(last.fired_at)
  const sessionId = text(last.session_id)
  if (startedAt === null || !sessionId) return []
  if (!text(last.status).endsWith('_FAILED')) return [{ sessionId, startedAt, status: 'unknown', summary: null }]
  return [{ sessionId, startedAt, status: 'failed', summary: null, ask: { kind: 'failure', text: null } }]
}

/** Traduit une tâche cloud ; `null` pour ce qui n'a plus à être affiché. */
export const toTask = (raw: Json, now: number): Task | null => {
  const id = text(raw.id)
  const isEnabled = raw.enabled === true
  const isReminder = raw.created_kind === 'reminder'
  // Rappels passés, et anciennes copies déplacées vers un projet.
  if (!id || (!isEnabled && (isReminder || text(raw.ended_reason) === 'moved_to_project'))) return null
  const { zone, cron } = splitCron(text(raw.cron_expression))
  const offset = zoneOffset(zone, now)
  const derived = (raw.derived_state ?? {}) as Json
  return {
    key: `cloud:${id}`,
    origin: 'cloud',
    title: text(raw.name),
    cron: cron === '' ? null : cron,
    offsetMinutes: offset ?? 0,
    isEnabled,
    isReminder,
    createdAt: millis(raw.created_at),
    rescheduledAt: null,
    lastRunAt: millis(raw.last_fired_at),
    nextRunAt: millis(raw.run_once_at) ?? millis(raw.next_run_at),
    runs: lastFire(raw),
    isPersistent: raw.persist_session === true,
    isRunning: false,
    summary: text(derived.prompt).slice(0, 400),
    source: text(raw.hearth_channel_id),
  }
}

/** Lit une page renvoyée par RemoteTrigger. */
export const parsePage = (body: string): { items: Json[]; cursor: string | null } => {
  const page = JSON.parse(body.slice(body.indexOf('{'))) as Json
  if (!Array.isArray(page.data)) throw new Error('not-a-list')
  return { items: page.data as Json[], cursor: text(page.next_cursor) || null }
}
