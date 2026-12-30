import type { Ask, Folder, Layout, Run, Task } from '../types'
import type { Messages } from './i18n'

export const UNSORTED = 'unsorted'
const MINUTE = 60_000
const DAY = 86_400_000
/** Un passage n'est signalé manqué qu'après ce délai. */
const GRACE = 2 * 60 * MINUTE

/** Une demande plus ancienne est laissée de côté. */
const FORGOTTEN = 7 * DAY

export type Status = 'waiting' | 'running' | 'late' | 'active' | 'planned' | 'paused' | 'done'

type Cron = { minutes: Set<number>; hours: Set<number>; days: Set<number>; months: Set<number>; weekdays: Set<number>; anyDay: boolean; anyWeekday: boolean }

const field = (text: string, min: number, max: number): Set<number> => {
  const found = new Set<number>()
  for (const part of text.split(',')) {
    const [range = '', step] = part.split('/')
    const [from, to] = range === '*' ? [min, max] : range.split('-').map(Number)
    const first = from ?? NaN
    const last = to ?? (step === undefined ? first : max)
    const by = step === undefined ? 1 : Number(step)
    if (![first, last, by].every(Number.isInteger) || by < 1 || first < min || last > max) {
      throw new Error(`unreadable cron: ${text}`)
    }
    for (let value = first; value <= last; value += by) found.add(value)
  }
  return found
}

/** Sépare le préfixe `CRON_TZ=` de l'expression. */
export const splitCron = (raw: string): { zone: string | null; cron: string } => {
  const match = /^(?:CRON_)?TZ=(\S+)\s+(.*)$/.exec(raw.trim())
  return match ? { zone: match[1] ?? null, cron: match[2] ?? '' } : { zone: null, cron: raw.trim() }
}

const parse = (cron: string): Cron | null => {
  const parts = cron.split(/\s+/)
  if (parts.length !== 5) return null
  const [minutes = '', hours = '', days = '', months = '', weekdays = ''] = parts
  try {
    const week = field(weekdays, 0, 7)
    if (week.has(7)) week.add(0)
    return {
      minutes: field(minutes, 0, 59),
      hours: field(hours, 0, 23),
      days: field(days, 1, 31),
      months: field(months, 1, 12),
      weekdays: week,
      anyDay: days.startsWith('*'),
      anyWeekday: weekdays.startsWith('*'),
    }
  } catch {
    return null
  }
}

const matchesDay = (cron: Cron, date: Date): boolean => {
  if (!cron.months.has(date.getUTCMonth() + 1)) return false
  const isDay = cron.days.has(date.getUTCDate())
  const isWeekday = cron.weekdays.has(date.getUTCDay())
  // Règle POSIX : si les deux champs sont restreints, l'un des deux suffit.
  return cron.anyDay || cron.anyWeekday ? isDay && isWeekday : isDay || isWeekday
}

/** Occurrence la plus proche de `from`, vers le passé (-1) ou le futur (1). */
export const occurrence = (raw: string, offsetMinutes: number, from: number, direction: 1 | -1): number | null => {
  const cron = parse(raw)
  if (!cron) return null
  const shift = offsetMinutes * MINUTE
  const local = from + shift
  const midnight = Math.floor(local / DAY) * DAY
  const sort = (values: Set<number>) => [...values].sort((a, b) => (a - b) * direction)
  const hours = sort(cron.hours)
  const minutes = sort(cron.minutes)
  for (let index = 0; index <= 366; index += 1) {
    const day = midnight + index * direction * DAY
    if (!matchesDay(cron, new Date(day))) continue
    for (const hour of hours) {
      for (const minute of minutes) {
        const at = day + (hour * 60 + minute) * MINUTE
        if (direction === -1 ? at <= local : at > local) return at - shift
      }
    }
  }
  return null
}

export const nextRun = (task: Task, now: number): number | null => {
  if (!task.isEnabled) return null
  if (task.cron) return occurrence(task.cron, task.offsetMinutes, now, 1)
  return task.nextRunAt
}

/** Exécution qui attend la personne, la plus récente d'abord. Un échec ne compte plus dès que la tâche est repartie. */
export const pendingRun = (task: Task, now: number): (Run & { ask: Ask }) | null => {
  for (const [index, run] of task.runs.entries()) {
    if (run.ask && now - run.startedAt < FORGOTTEN && (index === 0 || run.ask.kind !== 'failure')) return { ...run, ask: run.ask }
  }
  return null
}

/** Heure prévue du dernier passage qui n'a pas eu lieu ; `null` si tout est en ordre. */
export const missedRun = (task: Task, now: number): number | null => {
  if (!task.isEnabled || !task.cron) return null
  const expected = occurrence(task.cron, task.offsetMinutes, now - GRACE, -1)
  const known = task.lastRunAt ?? task.createdAt
  if (expected === null || known === null || expected < (task.rescheduledAt ?? 0)) return null
  // Une minute de marge : le déclenchement peut précéder l'heure de quelques secondes.
  return expected > known + MINUTE ? expected : null
}

/** `excused` : passage manqué que la personne a jugé normal. Le suivant alerte de nouveau. */
export const statusOf = (task: Task, now: number, excused = 0): Status => {
  if (pendingRun(task, now)) return 'waiting'
  if (task.isRunning) return 'running'
  if (!task.isEnabled) return task.cron ? 'paused' : 'done'
  if (!task.cron) return 'planned'
  return (missedRun(task, now) ?? 0) > excused ? 'late' : 'active'
}

/** Déplace les heures d'un cron vers un autre fuseau ; `null` si les jours du mois changeraient. */
const shiftCron = (cron: Cron, minutes: number): Cron | null => {
  const starts = [...cron.hours].flatMap(hour => [...cron.minutes].map(minute => hour * 60 + minute + minutes))
  const moves = new Set(starts.map(start => Math.floor(start / 1440)))
  const [move = 0] = moves
  const isEveryDay = cron.anyDay && cron.anyWeekday
  if (!isEveryDay && (moves.size > 1 || (move !== 0 && !cron.anyDay))) return null
  const wrap = (value: number, size: number) => ((value % size) + size) % size
  return {
    ...cron,
    hours: new Set(starts.map(start => Math.floor(wrap(start, 1440) / 60)).sort((a, b) => a - b)),
    minutes: new Set(starts.map(start => wrap(start, 60))),
    weekdays: new Set([...cron.weekdays].filter(day => day < 7).map(day => wrap(day + move, 7)).sort((a, b) => a - b)),
  }
}

const two = (value: number) => String(value).padStart(2, '0')
const zoneLabel = (offset: number) => (offset === 0 ? 'UTC' : `UTC${offset > 0 ? '+' : '-'}${Math.floor(Math.abs(offset) / 60)}${offset % 60 === 0 ? '' : `:${two(Math.abs(offset) % 60)}`}`)

/**
 * Dit la répétition à l'heure de l'ordinateur (`here`) quand la tâche suit un
 * autre fuseau (`there`). Une expression illisible est montrée telle quelle.
 */
export const describeCron = (raw: string, m: Messages, there = 0, here = there): string => {
  const source = parse(raw)
  if (!source) return raw
  const cron = here === there ? source : shiftCron(source, here - there)
  if (!cron) return `${describeCron(raw, m)} (${zoneLabel(there)})`
  const [, hourText = ''] = raw.split(/\s+/)
  const [minute = 0] = cron.minutes
  const isEveryHour = hourText === '*'
  const time = isEveryHour
    ? cron.minutes.size === 1 ? m.cron.hourly : m.cron.perHour(cron.minutes.size)
    : cron.hours.size <= 3 && cron.minutes.size === 1
      ? m.cron.atTimes([...cron.hours].map(hour => m.time(hour, minute)))
      : m.cron.perDay(cron.hours.size * cron.minutes.size)
  if (!cron.anyWeekday) {
    const days = [...cron.weekdays].filter(day => day < 7)
    const isWorkdays = days.length === 5 && !days.includes(0) && !days.includes(6)
    return `${isWorkdays ? m.cron.workdays : days.map(day => m.cron.weekdays[day]).join(', ')} ${time}`
  }
  if (!cron.anyDay) return `${m.cron.monthDays([...cron.days])} ${time}`
  return isEveryHour ? time : `${m.cron.daily} ${time}`
}

export const formatDate = (at: number, offsetMinutes: number, m: Messages): string => {
  const date = new Date(at + offsetMinutes * MINUTE)
  return m.moment(m.date(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()), m.time(date.getUTCHours(), date.getUTCMinutes()))
}

/** Durée entre deux instants, dans l'unité la plus parlante. */
export const span = (at: number, now: number, m: Messages): string => {
  const delta = Math.abs(at - now)
  if (delta < 60 * MINUTE) return m.minutes(Math.max(1, Math.round(delta / MINUTE)))
  return delta < DAY ? m.hours(Math.round(delta / (60 * MINUTE))) : m.days(Math.round(delta / DAY))
}

export const relative = (at: number, now: number, m: Messages): string => (at > now ? m.ahead : m.ago)(span(at, now, m))

/** Au-delà, les heures et les minutes n'apportent plus rien. */
const DAYS_ONLY_FROM = 30

/** Temps avant ou depuis un instant, à la minute près : « il y a 2 jours 3 h 10 min », ou tout en lettres. */
export const exactly = (at: number, now: number, m: Messages, style: 'short' | 'full' = 'short'): string => {
  const total = Math.round(Math.abs(at - now) / MINUTE)
  if (total === 0) return at > now ? m.soon : m.justNow
  const [days, hours, minutes] = [Math.floor(total / 1440), Math.floor(total / 60) % 24, total % 60]
  const units = style === 'full' ? m.full : { ...m, days: m.full.days }
  const parts = [
    days > 0 ? units.days(days) : '',
    hours > 0 && days < DAYS_ONLY_FROM ? units.hours(hours) : '',
    minutes > 0 && days < DAYS_ONLY_FROM ? units.minutes(minutes) : '',
  ].filter(part => part !== '')
  return (at > now ? m.ahead : m.ago)(style === 'full' ? m.and(parts) : parts.join(' '))
}

/** Part du temps écoulé entre le dernier passage et le prochain, de 0 à 1 ; `null` si l'un manque. */
export const progressOf = (task: Task, now: number): number | null => {
  const next = nextRun(task, now)
  if (next === null || task.cron === null || task.lastRunAt === null || task.lastRunAt >= now) return null
  return (now - task.lastRunAt) / (next - task.lastRunAt)
}

export const folderOf = (task: Task, layout: Layout): string => {
  const known = new Set(layout.folders.map(folder => folder.id))
  const chosen = layout.assignments[task.key]
  if (chosen && known.has(chosen)) return chosen
  // Le chemin le plus précis l'emporte : ~/a/b avant ~/a.
  const source = Object.keys(layout.sources)
    .filter(prefix => task.source === prefix || task.source.startsWith(`${prefix}/`))
    .sort((a, b) => b.length - a.length)[0]
  const guessed = source === undefined ? undefined : layout.sources[source]
  return guessed && known.has(guessed) ? guessed : UNSORTED
}

export type Node = { folder: Folder; tasks: Task[]; children: Node[]; color: string }

const FALLBACK_COLOR = '#7d8590'
/** Couleurs données, dans l'ordre, aux dossiers principaux qui n'en ont pas. */
const SPARE_COLORS = ['#0e9aa7', '#c0563b', '#5b6ee1', '#a855a0', '#4f9d4f', '#946c3f']

export const buildTree = (tasks: Task[], layout: Layout, unsortedLabel: string): Node[] => {
  const nodes = new Map<string, Node>()
  for (const folder of layout.folders) nodes.set(folder.id, { folder, tasks: [], children: [], color: folder.color ?? FALLBACK_COLOR })
  const unsorted: Node = { folder: { id: UNSORTED, label: unsortedLabel, parent: null }, tasks: [], children: [], color: FALLBACK_COLOR }
  for (const task of tasks) (nodes.get(folderOf(task, layout)) ?? unsorted).tasks.push(task)
  const roots: Node[] = []
  const isLooped = (folder: Folder): boolean => {
    const seen = new Set([folder.id])
    let parent = folder.parent
    while (parent) {
      if (seen.has(parent)) return true
      seen.add(parent)
      parent = nodes.get(parent)?.folder.parent ?? null
    }
    return false
  }
  for (const node of nodes.values()) {
    const parent = node.folder.parent ? nodes.get(node.folder.parent) : undefined
    if (parent && !isLooped(node.folder)) parent.children.push(node)
    else roots.push(node)
  }
  if (unsorted.tasks.length > 0) roots.push(unsorted)
  const paint = (node: Node, color: string) => {
    node.color = node.folder.color ?? color
    for (const child of node.children) paint(child, node.color)
  }
  const used = new Set(layout.folders.map(folder => folder.color))
  const spare = SPARE_COLORS.filter(color => !used.has(color))
  let picked = 0
  for (const root of roots) {
    const isPlain = root.folder.color === undefined && root !== unsorted && spare.length > 0
    paint(root, isPlain ? spare[picked++ % spare.length] ?? root.color : root.color)
  }
  return roots
}

export const allTasks = (node: Node): Task[] => [...node.tasks, ...node.children.flatMap(allTasks)]

export const findNode = (roots: Node[], id: string | null): Node | null => {
  for (const node of roots) {
    if (node.folder.id === id) return node
    const inner = findNode(node.children, id)
    if (inner) return inner
  }
  return null
}

/** Garde les tâches utiles à l'écran. Une branche dont tout est masqué disparaît ; un dossier vide reste, pour qu'on puisse y ranger. */
export const prune = (roots: Node[], keep: (task: Task) => boolean): Node[] =>
  roots
    .filter(node => allTasks(node).length === 0 || allTasks(node).some(keep))
    .map(node => ({ ...node, tasks: node.tasks.filter(keep), children: prune(node.children, keep) }))
