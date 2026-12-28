import type { Run, RunStatus, Task } from '../types'
import { occurrence } from './model'

const MINUTE = 60_000
/** Sans fin de tour depuis ce délai, une exécution n'est plus dite en cours. */
const STALE = 30 * MINUTE
const MAX_SUMMARY = 320
export const MAX_RUNS = 5

type Entry = { at: number; kind: string; body: string }

const readEntries = (log: string): Entry[] => {
  const entries: Entry[] = []
  for (const line of log.split('\n')) {
    const match = /^\[(\d{4}-\d\d-\d\dT[^\]]+)\] (tool_use [\w-]+|tool_result ERROR|\w+): ?(.*)$/.exec(line)
    const at = Date.parse(match?.[1] ?? '')
    if (match && !Number.isNaN(at)) entries.push({ at, kind: match[2] ?? '', body: match[3] ?? '' })
  }
  return entries.sort((a, b) => a.at - b.at)
}

/** Texte simple et court : sans mise en forme, ni marque de coupure du journal. */
const plain = (value: string): string => {
  const flat = value
    .replace(/\s*…? ?\[\+\d+ chars\]\s*$/, '…')
    .replace(/\*\*|`/g, '')
    .replace(/\s*\n+\s*(?:[-•] )?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return flat.length > MAX_SUMMARY ? `${flat.slice(0, MAX_SUMMARY - 1).trimEnd()}…` : flat
}

/** Texte d'un message publié ; le JSON du journal peut être coupé. */
const postedText = (body: string): string => {
  const raw = /"text":"((?:[^"\\]|\\.)*)/.exec(body)?.[1] ?? ''
  try {
    return plain(JSON.parse(`"${raw}"`) as string)
  } catch {
    return plain(raw.replace(/\\n/g, '\n').replace(/\\"/g, '"'))
  }
}

const summarize = (entries: Entry[], now: number): Pick<Run, 'status' | 'summary' | 'note'> => {
  const last = entries[entries.length - 1]
  const isOver = last?.kind === 'result'
  let status: RunStatus = 'unknown'
  if (isOver) status = last.body.includes('is_error=true') ? 'failed' : 'done'
  else if (last && now - last.at < STALE) status = 'running'

  const posted = entries.filter(entry => /^tool_use .*__post_message$/.test(entry.kind)).map(entry => postedText(entry.body)).filter(Boolean)
  const spoken = entries.filter(entry => entry.kind === 'assistant' && entry.body !== '[thinking]').map(entry => plain(entry.body)).filter(Boolean)
  const summary = posted[posted.length - 1] ?? spoken[spoken.length - 1]
  if (summary !== undefined) return { status, summary }
  if (!isOver) return { status, summary: null }
  // Fini sans un mot : la dernière réponse d'outil dit si le travail a pu se faire.
  const answers = entries.filter(entry => entry.kind.startsWith('tool_result') && !/^(Acknowledged|Status updated)/.test(entry.body))
  const answer = answers[answers.length - 1]
  if (answer?.kind === 'tool_result ERROR') {
    return { status: 'blocked', summary: plain(answer.body.replace(/<[^>]*>/g, '')), note: 'error' }
  }
  return { status, summary: null, note: 'silent' }
}

/**
 * Découpe le journal d'une session en exécutions. Une session persistante en
 * contient plusieurs : chacune va d'une heure prévue à la suivante.
 */
export const parseLog = (log: string, task: Task, fire: Run, hasOlder: boolean, now: number): Run[] => {
  const entries = readEntries(log)
  if (entries.length === 0) return [fire]
  if (!task.isPersistent || !task.cron) return [{ ...fire, ...summarize(entries, now) }]
  const groups = new Map<number, Entry[]>()
  for (const entry of entries) {
    const due = occurrence(task.cron, task.offsetMinutes, entry.at + MINUTE, -1) ?? 0
    groups.set(due, [...(groups.get(due) ?? []), entry])
  }
  const runs = [...groups.values()].map(group => ({ sessionId: fire.sessionId, startedAt: group[0]?.at ?? fire.startedAt, ...summarize(group, now) }))
  // La page commence au milieu de l'exécution la plus ancienne.
  if (hasOlder && runs.length > 1) runs.shift()
  return runs.reverse().slice(0, MAX_RUNS)
}

/** Ajoute les départs connus à ceux déjà vus, sans doublon. */
export const mergeRuns = (seen: readonly Run[], fresh: readonly Run[]): Run[] => {
  const bySession = new Map([...seen, ...fresh].map(run => [run.sessionId, run]))
  return [...bySession.values()].sort((a, b) => b.startedAt - a.startedAt).slice(0, MAX_RUNS)
}
