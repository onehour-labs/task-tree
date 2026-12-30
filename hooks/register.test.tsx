import type { On } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'

import type { Layout, Run, Task } from '../types'
import { parsePage, toTask, zoneOffset } from './cloud'
import { CATALOGS, LANGUAGES, explain, languageOf } from './i18n'
import { taskIcon } from './icon'
import { excuse, addFolder, assign, paint, removeFolder, rename, speak } from './layout'
import { runLink, taskLink } from './links'
import { liveOf, toSession } from './local'
import { mergeRuns, parseLog } from './log'
import { WIDE_FROM, layMap, shortTitle } from './map'
import type { Area } from './map'
import { drawings } from './wires'
import { UNSORTED, buildTree, exactly, progressOf, describeCron, folderOf, formatDate, missedRun, nextRun, occurrence, pendingRun, prune, relative, splitCron, statusOf } from './model'

const NOW = Date.UTC(2026, 11, 28, 11, 30) // lundi, 15 h 30 à Maurice
const HOUR = 3_600_000

const task = (patch: Partial<Task> = {}): Task => ({
  key: 'local:a', origin: 'local', title: 'Alpha', cron: '0 9 * * *', offsetMinutes: 240, isEnabled: true, isReminder: false,
  createdAt: Date.UTC(2026, 0, 1), rescheduledAt: null, lastRunAt: Date.UTC(2026, 11, 28, 5, 3), nextRunAt: null, runs: [], isPersistent: false,
  isRunning: false, summary: '', source: '~/work/alpha', ...patch,
})
const layout: Layout = {
  folders: [
    { id: 'work', label: 'Travail', parent: null, color: '#2f8fd8' },
    { id: 'alpha', label: 'Alpha & Co', parent: 'work' },
  ],
  assignments: { 'local:pinned': 'alpha', 'local:ghost': 'gone' },
  sources: { '~/work': 'work', '~/work/alpha': 'alpha' },
}

describe('cron', () => {
  test('finds the previous and next runs in the zone of the task', () => {
    expect(occurrence('0 9 * * *', 240, NOW, -1)).toBe(Date.UTC(2026, 11, 28, 5))
    expect(occurrence('0 9 * * *', 240, NOW, 1)).toBe(Date.UTC(2026, 11, 29, 5))
    expect(occurrence('0 8 1 * *', 240, NOW, 1)).toBe(Date.UTC(2027, 0, 1, 4))
    expect(occurrence('0 7 * * 1-5', 240, Date.UTC(2026, 11, 27, 12), -1)).toBe(Date.UTC(2026, 11, 25, 3))
    expect(occurrence('0 7 * * 7', 0, NOW, -1)).toBe(Date.UTC(2026, 11, 27, 7))
  })
  test('refuses what it cannot read', () => {
    expect(occurrence('every day', 0, NOW, 1)).toBe(null)
    expect(occurrence('99 9 * * *', 0, NOW, 1)).toBe(null)
    expect(describeCron('99 9 * * *', CATALOGS.fr)).toBe('99 9 * * *')
  })
  test('says the repetition in French', () => {
    expect(splitCron('CRON_TZ=Indian/Mauritius 8 9 * * 2,5')).toEqual({ zone: 'Indian/Mauritius', cron: '8 9 * * 2,5' })
    expect(describeCron('8 9 * * 2,5', CATALOGS.fr)).toBe('mar., ven. à 9 h 08')
    expect(describeCron('0 7 * * 1-5', CATALOGS.fr)).toBe('en semaine à 7 h 00')
    expect(describeCron('15 * * * *', CATALOGS.fr)).toBe('toutes les heures')
    expect(describeCron('0 9 1,15 * *', CATALOGS.fr)).toBe('le 1 et le 15 du mois à 9 h 00')
  })
})

describe('status', () => {
  test('tells a missed run from one that is not due', () => {
    expect(statusOf(task(), NOW)).toBe('active')
    expect(statusOf(task({ lastRunAt: NOW - 72 * HOUR }), NOW)).toBe('late')
    expect(statusOf(task({ lastRunAt: null, createdAt: NOW - HOUR }), NOW)).toBe('active')
    expect(statusOf(task({ cron: null, nextRunAt: NOW + HOUR }), NOW)).toBe('planned')
    expect(statusOf(task({ isEnabled: false }), NOW)).toBe('paused')
    expect(statusOf(task({ isEnabled: false, cron: null }), NOW)).toBe('done')
    expect(statusOf(task({ isRunning: true }), NOW)).toBe('running')
    expect(nextRun(task({ isEnabled: false }), NOW)).toBe(null)
  })
})

describe('missed runs', () => {
  const due = Date.UTC(2026, 11, 28, 5)
  const late = task({ lastRunAt: NOW - 72 * HOUR })
  test('expects nothing from before a change of schedule', () => {
    // Partie à 9 h 40, puis déplacée de 9 h 40 à 10 h 06 après son passage.
    const moved = task({ cron: '6 10 * * *', lastRunAt: Date.UTC(2026, 11, 28, 5, 41), rescheduledAt: Date.UTC(2026, 11, 28, 8, 22) })
    expect(statusOf(moved, NOW)).toBe('active')
    expect(statusOf({ ...moved, rescheduledAt: null }, NOW)).toBe('late')
    // Le lendemain, un vrai oubli alerte bien.
    expect(statusOf(moved, NOW + 24 * HOUR)).toBe('late')
  })
  test('clears an excused run, and alerts again on the next one', () => {
    expect(missedRun(late, NOW)).toBe(due)
    expect(statusOf(late, NOW, due)).toBe('active')
    expect(statusOf(late, NOW + 24 * HOUR, due)).toBe('late')
    expect(missedRun(task({ isEnabled: false }), NOW)).toBe(null)
  })
  test('keeps the other excuses, and leaves nothing behind', () => {
    const both = excuse('b', 2)(excuse('a', 1)(layout))
    expect(both.excused).toEqual({ a: 1, b: 2 })
    expect(excuse('b', null)(excuse('a', null)(both))).toEqual(layout)
  })
})

describe('times', () => {
  test('says days, hours and minutes, and leaves out what is zero', () => {
    const ahead = NOW + 52 * HOUR + 12 * 60_000
    expect(exactly(ahead, NOW, CATALOGS.fr)).toBe('dans 2 jours 4 h 12 min')
    expect(exactly(ahead, NOW, CATALOGS.fr, 'full')).toBe('dans 2 jours, 4 heures et 12 minutes')
    expect(exactly(NOW - 25 * HOUR, NOW, CATALOGS.fr, 'full')).toBe('il y a 1 jour et 1 heure')
    expect(exactly(NOW - 48 * HOUR, NOW, CATALOGS.en)).toBe('2 days ago')
    expect(exactly(NOW - 61 * 60_000, NOW, CATALOGS.de, 'full')).toBe('vor 1 Stunde und 1 Minute')
    expect(exactly(ahead, NOW, CATALOGS.es, 'full')).toBe('en 2 días, 4 horas y 12 minutos')
  })
  test('drops the hours of a distant date, and names the present', () => {
    expect(exactly(NOW + 45 * 24 * HOUR + 3 * HOUR, NOW, CATALOGS.fr)).toBe('dans 45 jours')
    expect(exactly(NOW, NOW, CATALOGS.fr)).toBe("à l'instant")
    expect(exactly(NOW + 1000, NOW, CATALOGS.fr)).toBe("d'un instant à l'autre")
  })
  test('measures the way to the next run, only between two known runs', () => {
    const progress = progressOf(task({ lastRunAt: Date.UTC(2026, 11, 28, 5) }), NOW) ?? -1
    expect(progress > 0 && progress < 1).toBe(true)
    expect(progressOf(task({ lastRunAt: null }), NOW)).toBe(null)
    expect(progressOf(task({ isEnabled: false }), NOW)).toBe(null)
    expect(progressOf(task({ cron: null, nextRunAt: NOW + HOUR }), NOW)).toBe(null)
  })
})

describe('folders', () => {
  test('uses the choice, then the closest source, then the unsorted folder', () => {
    expect(folderOf(task({ key: 'local:pinned', source: '' }), layout)).toBe('alpha')
    expect(folderOf(task(), layout)).toBe('alpha')
    expect(folderOf(task({ source: '~/work/beta' }), layout)).toBe('work')
    expect(folderOf(task({ source: '~/workshop' }), layout)).toBe(UNSORTED)
    expect(folderOf(task({ key: 'local:ghost', source: '' }), layout)).toBe(UNSORTED)
  })
  test('survives folders that contain each other', () => {
    const looped: Layout = { ...layout, folders: [{ id: 'a', label: 'A', parent: 'b' }, { id: 'b', label: 'B', parent: 'a' }], sources: { '~/work': 'a' } }
    expect(prune(buildTree([task()], looped, ''), () => true).length).toBe(2)
  })
  test('keeps an empty folder, and hides one whose tasks are all hidden', () => {
    const roots = buildTree([task({ source: '~/work' })], { ...layout, folders: [...layout.folders, { id: 'new', label: 'Neuf', parent: null }] }, '')
    expect(prune(roots, () => true).map(node => node.folder.id)).toEqual(['work', 'new'])
    expect(prune(roots, () => false).map(node => node.folder.id)).toEqual(['new'])
  })
})

describe('cloud', () => {
  test('keeps live tasks and drops old reminders and moved copies', () => {
    const raw = { id: 'trig_1', name: 'Veille', enabled: true, cron_expression: 'CRON_TZ=Indian/Mauritius 0 9 * * *', created_kind: 'routine' }
    expect(toTask(raw, NOW)?.offsetMinutes).toBe(240)
    expect(toTask({ ...raw, enabled: false, created_kind: 'reminder' }, NOW)).toBe(null)
    expect(toTask({ ...raw, enabled: false, ended_reason: 'moved_to_project' }, NOW)).toBe(null)
    expect(toTask({ ...raw, id: undefined }, NOW)).toBe(null)
  })
  test('reads a page and refuses another shape', () => {
    expect(parsePage('{"data":[{}],"next_cursor":"x"}').cursor).toBe('x')
    let failed = false
    try { parsePage('{"error":1}') } catch { failed = true }
    expect(failed).toBe(true)
  })
})

describe('map', () => {
  const folders = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, label: `Dossier ${id}`, parent: id === 'b' ? 'a' : null, color: '#2f8fd8' }))
  const tasks = folders.flatMap(({ id }, index) => Array.from({ length: index + 1 }, (_, rank) =>
    task({ key: `local:${id}${rank}`, title: rank % 2 ? 'Court' : 'Un titre bien plus long que la largeur de sa carte, sur deux lignes', source: id })))
  const roots = buildTree(tasks, { folders, assignments: {}, sources: Object.fromEntries(folders.map(({ id }) => [id, id])) }, '')
  const overlaps = (a: Area, b: Area) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01

  test('keeps every node apart and inside, at any width', () => {
    for (const columns of [30, 48, 80, WIDE_FROM - 1, WIDE_FROM, 160, 260]) {
      const map = layMap(roots, columns, { labels: [], hub: '', timesLength: one => one.title.length, toolCount: one => (one.title === 'Court' ? 1 : 3) })
      const nodes: Area[] = [map.hub, ...map.headings, ...map.cards]
      expect(map.cards.length).toBe(tasks.length)
      expect(map.headings.length).toBe(folders.length)
      expect(map.isWide).toBe(columns >= WIDE_FROM)
      expect(map.w <= Math.max(36, columns)).toBe(true)
      expect(nodes.every(one => one.w > 0 && one.h > 0 && one.x >= -0.01 && one.y >= -0.01 && one.x + one.w <= map.w + 0.01 && one.y + one.h <= map.h + 0.01)).toBe(true)
      expect(nodes.some((one, index) => nodes.slice(index + 1).some(other => overlaps(one, other)))).toBe(false)
      // Une liaison finit au bord d'un nœud, et n'en traverse aucun : le trait d'un coude, le couloir d'une courbe.
      expect(map.wires.length).toBe(map.cards.length + map.headings.length)
      const lanes = map.wires.flatMap(({ kind, from, to }): Area[] => {
        const [x, y] = [Math.min(from.x, to.x), Math.min(from.y, to.y)]
        const area = { x, y, w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) }
        return kind === 'curve' ? [area] : [{ ...area, x: from.x - 0.05, w: 0.1 }, { ...area, y: to.y - 0.05, h: 0.1 }]
      })
      expect(lanes.some(lane => map.cards.some(card => overlaps(lane, card)))).toBe(false)
      const images = drawings(map)
      expect(images.length).toBe(map.wires.filter(wire => wire.kind === 'curve').length + 1)
      expect(images.every(({ source, area }) => area.w > 0 && area.h > 0 && !/NaN|undefined|Infinity/.test(source))).toBe(true)
    }
  })
  test('puts branches on both sides of the centre when there is room', () => {
    const map = layMap(roots, 160, { labels: [], hub: '', timesLength: () => 0, toolCount: () => 1 })
    expect(map.cards.some(card => card.x < map.hub.x)).toBe(true)
    expect(map.cards.some(card => card.x > map.hub.x)).toBe(true)
  })
  test('drops a folder name already said by the tree', () => {
    expect(shortTitle('Travail : relire', ['Travail'])).toBe('Relire')
    expect(shortTitle('Autre : relire', ['Travail'])).toBe('Autre : relire')
  })
})

const PANE = {
  plugin: 'task-tree', component: 'Pane', requestId: 'task-tree',
  props: { title: 'Mes tâches', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

/** Le panneau, déjà ouvert. */
const UP = [{ id: 'task-tree', title: '', isShown: true, isFocused: false, isPlaced: true }] as never

const APP = '/Users/me/Library/Application Support/Claude'
const STORE = `${APP}/claude-code-sessions/account/organization`
const LAYOUT = '/Users/me/.claude/task-tree/layout.json'

/** Une tâche telle que l'app l'écrit dans son registre. */
const entry = (patch: Record<string, unknown> = {}) => ({
  id: 'a', displayName: 'Alpha', cronExpression: '0 9 * * *', enabled: true, createdAt: '2026-01-01T00:00:00Z',
  lastRunAt: '2026-12-28T05:03:00Z', filePath: '/Users/me/.claude/scheduled-tasks/a/SKILL.md', cwd: '/Users/me/work/alpha', ...patch,
})
const LATE = entry({ id: 'late', displayName: 'Oubliée', lastRunAt: new Date(NOW - 90 * HOUR).toISOString() })

/** Un Mac de test, en mémoire : ses fichiers, ce que le panneau en a lu, et ce qu'il enregistre. */
const mac = (on: On, entries: unknown[], options: { locale?: string; files?: Record<string, string>; beforeSave?: () => void } = {}) => {
  const files = new Map<string, string>(Object.entries({
    [`${APP}/config.json`]: `{"locale": "${options.locale ?? 'fr-FR'}", "secret": "never read"}`,
    [`${STORE}/scheduled-tasks.json`]: JSON.stringify({ scheduledTasks: entries }),
    [LAYOUT]: JSON.stringify(layout),
    ...options.files,
  }))
  const reads: { path: string; length: number | undefined }[] = []
  const isFolder = (path: string) => [...files.keys()].some(name => name.startsWith(`${path}/`))
  const fileOf = (path: string) => {
    const content = files.get(path)
    if (content === undefined) throw new Error(`${path} failed: ENOENT`)
    return content
  }
  mock.env(on, { HOME: '/Users/me' })
  on('fs.exists', (_, e) => ({ value: files.has(e.path) || isFolder(e.path) }))
  on('fs.stat', (_, e) => {
    if (e.path === '/etc/localtime') return { value: { kind: 'file', size: 1, mtimeMs: 1, isLink: true, realPath: '/var/db/timezone/zoneinfo/Indian/Mauritius' } }
    return { value: { kind: 'file', size: fileOf(e.path).length, mtimeMs: 1, isLink: false } }
  })
  on('fs.list', (_, e) => {
    if (!isFolder(e.path ?? '')) throw new Error(`${e.path} failed: ENOENT`)
    const names = new Set([...files.keys()].filter(name => name.startsWith(`${e.path}/`)).map(name => name.slice((e.path ?? '').length + 1).split('/')[0] ?? ''))
    return { value: [...names].map(name => {
      const content = files.get(`${e.path}/${name}`)
      return { name, kind: content === undefined ? 'dir' : 'file', size: content?.length ?? 0, mtimeMs: content === undefined ? 0 : 1, isLink: false } as const
    }) }
  })
  on('fs.read', (_, e) => {
    const { offset = 0, length } = e
    reads.push({ path: e.path, length })
    return { value: fileOf(e.path).slice(offset, length === undefined ? undefined : offset + length) }
  })
  const store = new Map<string, { value: unknown; version: number }>()
  on('store.get', (_, e) => {
    const { value, version } = store.get(e.key) ?? { value: undefined, version: 0 }
    return e.isVersioned ? { value, version } : { value }
  })
  on('store.set', (_, e) => {
    if (e.key === 'layout') options.beforeSave?.()
    const version = store.get(e.key)?.version ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    store.set(e.key, { value: e.value, version: version + 1 })
    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: version + 1 } }
  })
  const saved = () => store.get('layout')?.value as Layout | undefined
  return { files, reads, store, saved }
}

test('the pane shows both sources, and says when the cloud fails', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  mac(on, [entry(), LATE])
  on('tool.call', () => ({ deny: 'hors ligne' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  for (const surface of ['desktop', 'terminal', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /cloud illisibles : hors ligne/ })).toBeDefined()
    expect(await ui.find({ key: 'task-local:late' })).toBeDefined()
    await ui.unmount()
  }
})

const FIRE: Run = { sessionId: 'cse_1', startedAt: NOW - HOUR, status: 'unknown', summary: null }
const LOG = [
  '(content from cloud scheduled task runs)',
  '[2026-12-27T05:00:05Z] tool_use mcp__hearthbot__post_message: {"text":"Passage du 27 : **rien** à faire.\\n- Suite"}',
  '[2026-12-27T05:00:09Z] result: success is_error=false turns=2',
  '[2026-12-28T05:00:05Z] tool_use mcp__hearthbot__post_message: {"last_message":true,"text":"Deux \\"alertes\\" sur server-one… [+66 chars]',
  '[2026-12-28T05:00:06Z] tool_result: {"message_id":"x"}',
  '[2026-12-28T05:00:09Z] result: success is_error=false turns=2',
].join('\n')

describe('runs', () => {
  test('splits a persistent session into one run per due time', () => {
    const runs = parseLog(LOG, task({ isPersistent: true }), FIRE, false, NOW)
    expect(runs.map(run => run.summary)).toEqual(['Deux "alertes" sur server-one…', 'Passage du 27 : rien à faire. Suite'])
    expect(runs.map(run => run.status)).toEqual(['done', 'done'])
    // La plus ancienne est coupée par la page : elle n'est pas montrée.
    expect(parseLog(LOG, task({ isPersistent: true }), FIRE, true, NOW).length).toBe(1)
    expect(parseLog(LOG, task(), FIRE, false, NOW).length).toBe(1)
  })
  test('tells silence, a tool failure, a failed turn and a run in progress apart', () => {
    const read = (lines: string[]) => parseLog(lines.join('\n'), task(), FIRE, false, NOW)[0]
    const end = '[2026-12-28T11:15:09Z] result: success is_error=false'
    expect(read(['[2026-12-28T11:15:01Z] tool_result: []', end])).toEqual({ ...FIRE, status: 'done', summary: null, note: 'silent' })
    expect(read(['[2026-12-28T11:15:01Z] tool_result ERROR: timed out', '[2026-12-28T11:15:02Z] tool_result: Acknowledged', end])?.status).toBe('blocked')
    expect(read(['[2026-12-28T11:15:09Z] result: error is_error=true'])?.status).toBe('failed')
    expect(read(['[2026-12-28T11:15:09Z] assistant: [thinking]'])).toEqual({ ...FIRE, status: 'running' })
    expect(read(['[2026-12-28T05:15:09Z] assistant: [thinking]'])?.status).toBe('unknown')
    expect(read(['format inconnu'])).toEqual(FIRE)
  })
  test('remembers past fires once, newest first', () => {
    const older = { ...FIRE, sessionId: 'cse_0', startedAt: NOW - 25 * HOUR }
    expect(mergeRuns([older, FIRE], [FIRE]).map(run => run.sessionId)).toEqual(['cse_1', 'cse_0'])
  })
  test('builds links, and refuses an unexpected identifier', () => {
    expect(taskLink(task({ key: 'cloud:trig_1' }))).toBe('claude://claude.ai/epitaxy/scheduled/trig_1')
    expect(runLink(FIRE)).toBe('claude://claude.ai/code/session_1')
    expect(runLink({ ...FIRE, sessionId: 'local_a-b' })).toBe('claude://claude.ai/epitaxy/local_a-b')
    let failed = false
    try { taskLink(task({ key: 'local:../x?y' })) } catch { failed = true }
    expect(failed).toBe(true)
  })
})

test('a click on a task opens its runs over the tree, and paused tasks wait for their button', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.scroll', () => ({}))
  const clock = mock.clock(on, { now: NOW })
  const opened: string[] = []
  mac(on, [entry({ id: 'paused', displayName: 'Endormie', enabled: false })])
  on('process.run', (_, e) => {
    opened.push(e.argv.join(' '))
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const listed = {
    id: 'trig_1', name: 'Veille', enabled: true, cron_expression: 'CRON_TZ=Indian/Mauritius 0 9 * * *', last_fired_at: '2026-12-28T05:00:00Z',
    last_run: { fired_at: '2026-12-28T05:00:00Z', session_id: 'cse_1', status: 'ROUTINE_RUN_STATUS_SUCCEEDED' },
  }
  on('tool.call', (_, e) => {
    const { action } = e as unknown as { action: string }
    const result = action === 'list'
      ? { status: 200, json: JSON.stringify({ data: [listed], next_cursor: null }) }
      : { status: 200, json: '{"next_cursor":null}', summary: LOG }
    return { result } as never
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ key: 'task-local:paused' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Passage manqué' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'En pause' })).toBeUndefined()
  await ui.press({ key: 'paused' })
  expect(await ui.find({ type: 'Text', text: 'En pause' })).toBeDefined()
  expect(await ui.find({ key: 'task-local:paused' })).toBeDefined()
  expect(await ui.find({ key: 'open' })).toBeUndefined()
  await ui.press({ key: 'task-cloud:trig_1' })
  await clock.settle()
  expect(await ui.find({ type: 'Text', text: /alertes/ })).toBeDefined()
  // L'arbre reste dessiné sous la fiche.
  expect(await ui.find({ key: 'hub' })).toBeDefined()
  await ui.press({ key: 'open' })
  expect(opened).toEqual(['/usr/bin/open claude://claude.ai/epitaxy/scheduled/trig_1'])
  for (const key of ['close', 'veil']) {
    await ui.press({ key })
    expect(await ui.find({ key: 'open' })).toBeUndefined()
    await ui.press({ key: 'task-cloud:trig_1' })
    expect(await ui.find({ key: 'open' })).toBeDefined()
  }
  await ui.press({ key: 'close' })
  await ui.press({ key: 'folder-unsorted' })
  expect(await ui.find({ key: 'task-local:paused' })).toBeUndefined()
  await ui.press({ key: 'hub' })
  expect(await ui.find({ key: 'task-local:paused' })).toBeDefined()
  await ui.unmount()
})

test('a crowded tree still draws, at every width', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  mac(on, Array.from({ length: 120 }, (_, index) => entry({ id: `t${index}`, displayName: `Tâche ${index}`, cwd: index % 2 ? '/Users/me/work' : '/Users/me/work/alpha' })))
  on('tool.call', () => ({ deny: 'hors ligne' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  for (const bodyColumns of [40, 160]) {
    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns }, surface: 'desktop' })
    expect(await ui.find({ key: 'task-local:t119' })).toBeDefined()
    await ui.unmount()
  }
})

test('a new folder shows up empty at once, and an empty folder can be removed', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', () => ({}))
  const toasts: string[] = []
  on('ui.toast', (_, e) => { toasts.push(String((e as { text?: string }).text)); return { value: undefined } as never })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  const { saved } = mac(on, [entry()])
  on('tool.call', () => ({ deny: 'hors ligne' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.input({ key: 'new-folder', text: '  Neuf ' })
  await clock.settle()
  expect(await ui.find({ type: 'Text', text: 'Neuf' })).toBeDefined()
  expect(toasts.some(text => text.includes('« Neuf » créé'))).toBe(true)
  await ui.input({ key: 'new-folder', text: 'TRAVAIL' })
  await clock.settle()
  expect(toasts.some(text => text.includes('existe déjà'))).toBe(true)
  await ui.press({ key: 'folder-alpha' })
  expect(await ui.find({ key: 'remove' })).toBeUndefined()
  await ui.press({ key: 'hub' })
  expect(await ui.find({ key: 'color-#d14d41' })).toBeUndefined()
  await ui.press({ key: 'folder-neuf' })
  await ui.press({ key: 'color-#d14d41' })
  await clock.settle()
  expect(saved()?.folders.find(folder => folder.id === 'neuf')?.color).toBe('#d14d41')
  expect(JSON.stringify(await ui.find({ key: 'folder-neuf' }))).toContain('#d14d41')
  expect(await ui.find({ key: 'color-auto' })).toBeDefined()
  await ui.press({ key: 'remove' })
  await clock.settle()
  expect(await ui.find({ key: 'folder-neuf' })).toBeUndefined()
  expect(await ui.find({ key: 'folder-alpha' })).toBeDefined()
  await ui.unmount()
})

test('an icon tells the cloud from the Mac, and a one-time task from a recurring one', () => {
  expect(taskIcon('cloud', 'active', '#123456') === taskIcon('local', 'active', '#123456')).toBe(false)
  expect(taskIcon('local', 'active', '#123456').includes('fill="#123456"')).toBe(true)
  expect(taskIcon('local', 'planned', '#123456').includes('fill="none"')).toBe(true)
  expect(taskIcon('cloud', 'late', '#123456').includes('#123456')).toBe(false)
})

describe('languages', () => {
  test('follows the choice, then the app, then English', () => {
    expect(languageOf('de', 'fr-FR')).toBe('de')
    expect(languageOf(undefined, 'es_419')).toBe('es')
    expect(languageOf('auto', 'pt-BR')).toBe('en')
    expect(languageOf(null, null)).toBe('en')
  })
  test('says times, dates and repetition in each language', () => {
    const say = (language: keyof typeof CATALOGS) => {
      const m = CATALOGS[language]
      return [describeCron('5 14 * * 2,5', m), describeCron('0 0 1,15 * *', m), describeCron('0 9 * * 1-5', m), formatDate(NOW, 240, m), relative(NOW - 72 * HOUR, NOW, m), m.tasks(1)]
    }
    expect(say('en')).toEqual(['Tue, Fri at 2:05 PM', 'on day 1 and 15 of the month at 12:00 AM', 'on weekdays at 9:00 AM', 'Dec 28, 2026 at 3:30 PM', '3 d ago', '1 task'])
    expect(say('fr')).toEqual(['mar., ven. à 14 h 05', 'le 1 et le 15 du mois à 0 h 00', 'en semaine à 9 h 00', '28/12/2026 à 15 h 30', 'il y a 3 j', '1 tâche'])
    expect(say('es')).toEqual(['mar., vie. a las 14:05', 'el día 1 y 15 del mes a las 0:00', 'de lunes a viernes a las 9:00', '28/12/2026, 15:30', 'hace 3 d', '1 tarea'])
    expect(say('de')).toEqual(['Di., Fr. um 14:05', 'am 1. und 15. des Monats um 0:00', 'Mo. bis Fr. um 9:00', '28.12.2026, 15:30', 'vor 3 Tagen', '1 Aufgabe'])
  })
  test('says a repetition of another zone in the time of this computer', () => {
    const say = (cron: string, there = 0, here = 240) => describeCron(cron, CATALOGS.fr, there, here)
    expect(say('0 5 10 * *')).toBe('le 10 du mois à 9 h 00')
    expect(say('30 22 * * *')).toBe('chaque jour à 2 h 30')
    expect(say('0 22 * * 6')).toBe('dim. à 2 h 00')
    expect(say('0 22 10 * *')).toBe('le 10 du mois à 22 h 00 (UTC)')
    expect(say('0 2 1 * *', 240, -210)).toBe('le 1 du mois à 2 h 00 (UTC+4)')
    expect(say('0 9 * * 1-5', 60, 330)).toBe('en semaine à 13 h 30')
    expect(say('15 * * * *')).toBe('toutes les heures')
  })
  test('translates coded errors, and leaves other texts alone', () => {
    expect(explain(CATALOGS.en, 'bad-status: 500')).toBe('response 500')
    expect(explain(CATALOGS.fr, 'folder-exists: Été : 2')).toBe('le dossier « Été : 2 » existe déjà ici')
    expect(explain(CATALOGS.fr, 'hors ligne')).toBe('hors ligne')
    expect(explain(CATALOGS.fr, 'constructor')).toBe('constructor')
  })
  test('reads the offset of any zone, summer time included', () => {
    expect(zoneOffset('Indian/Mauritius', NOW)).toBe(240)
    expect(zoneOffset('Europe/Paris', NOW)).toBe(60)
    expect(zoneOffset('Europe/Paris', Date.UTC(2026, 6, 1))).toBe(120)
    expect(zoneOffset('Nowhere/Land', NOW)).toBe(null)
    for (const extra of [1, 29_999, 30_000, 59_999]) expect(zoneOffset('Indian/Mauritius', NOW + extra)).toBe(240)
  })
})

test('the centre takes the chosen name, and the panel the chosen language', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  const titles: string[] = []
  on('ui.open', (_, e) => { titles.push(String((e as { title?: string }).title)); return { value: { isPlaced: true } } })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  const { saved } = mac(on, [entry({ id: '', displayName: '' })], { locale: 'en-US' })
  on('tool.call', () => ({ deny: 'offline' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const says = async (text: string) => (await ui.find({ type: 'Text', text })) !== undefined
  expect(await says('My Agents')).toBe(true)
  expect(await says('Untitled')).toBe(true)
  expect(await ui.find({ key: 'hub-name' })).toBeUndefined()
  await ui.press({ key: 'settings' })
  await ui.input({ key: 'hub-name', text: 'QG' })
  await clock.settle()
  expect(await says('QG')).toBe(true)
  for (const language of LANGUAGES) {
    await ui.select({ key: 'language', value: language })
    await clock.settle()
    expect(await says(CATALOGS[language].legend.active)).toBe(true)
    expect(await says(CATALOGS[language].legend.progress)).toBe(true)
    expect(await says('QG')).toBe(true)
    expect(titles.at(-1)).toBe(CATALOGS[language].title)
  }
  await ui.select({ key: 'language', value: 'auto' })
  await ui.input({ key: 'hub-name', text: '' })
  await clock.settle()
  expect(await says('My Agents')).toBe(true)
  await ui.unmount()
})

test('nothing opens or reads before the command, and a closed panel stays closed', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  let isUp = false
  const titles: string[] = []
  on('ui.panes', () => ({ value: isUp ? UP : ([] as never) }))
  on('ui.open', (_, e) => { isUp = true; titles.push(String((e as { title?: string }).title)); return { value: { isPlaced: true } } })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  const { reads } = mac(on, [entry()])
  const registry = () => reads.filter(read => read.path.endsWith('scheduled-tasks.json')).length
  on('tool.call', () => ({ deny: 'hors ligne' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(11 * 60_000)
  expect([titles.length, reads.length]).toEqual([0, 0])
  await $.command.run({ command: 'task-tree', args: '' } as never)
  await clock.settle()
  expect(registry()).toBe(1)
  // La première lecture apprend la langue de l'app, et refait le titre.
  expect(titles).toEqual(['My tasks', 'Mes tâches'])
  await clock.advance(5 * 60_000)
  expect(registry() > 1).toBe(true)
  isUp = false
  const before = reads.length
  await clock.advance(11 * 60_000)
  expect([titles.length, reads.length]).toEqual([2, before])
})

test('the first drawing already speaks the language of the last session', async ($, on) => {
  const described: string[] = []
  on('command.register', (_, e) => { described.push(String((e as { description?: string }).description)); return { value: { command: 'task-tree' } } })
  on('ui.panes', () => ({ value: [] as never }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  mock.store(on, { language: 'de' })
  mock.clock(on, { now: NOW })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(described).toEqual([CATALOGS.de.command])
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: CATALOGS.de.loadingTasks })).toBeDefined()
  await ui.unmount()
})

describe('layout', () => {
  const code = (edit: () => unknown) => {
    try { edit() } catch (error) { return (error as Error).message }
    return null
  }
  test('gives each new folder its own identifier', () => {
    const once = addFolder(' Été & co ', null)(layout)
    expect(once.folders.at(-1)).toEqual({ id: 'ete-co', label: 'Été & co', parent: null })
    expect(addFolder('Été co', null)(once).folders.at(-1)?.id).toBe('ete-co-2')
    expect(addFolder('休暇', 'work')(layout).folders.at(-1)).toEqual({ id: 'folder', label: '休暇', parent: 'work' })
  })
  test('refuses what would lose a task or a folder', () => {
    expect(code(() => addFolder('TRAVAIL', null)(layout))).toBe('folder-exists: TRAVAIL')
    expect(code(() => addFolder('Neuf', 'gone')(layout))).toBe('unknown-folder')
    expect(code(() => assign('local:a', 'gone')(layout))).toBe('unknown-folder')
    expect(code(() => removeFolder('alpha')(layout))).toBe('folder-in-use')
    expect(code(() => removeFolder('gone')(layout))).toBe('unknown-folder')
  })
  test('goes back to the automatic color, name and language', () => {
    expect('color' in (paint('work', null)(layout).folders[0] ?? {})).toBe(false)
    expect(rename('  Mon   QG ')(layout).hub).toBe('Mon QG')
    expect('hub' in rename(' ')({ ...layout, hub: 'QG' })).toBe(false)
    expect('language' in speak('auto')({ ...layout, language: 'de' })).toBe(false)
  })
})

test('a session says how its run ended', () => {
  const base = { sessionId: 'local_1', cliSessionId: 'c1', createdAt: NOW }
  expect(toSession({ ...base, postTurnSummary: { status_category: 'review_ready', status_detail: 'Fait' } }).run).toEqual({ sessionId: 'local_1', startedAt: NOW, status: 'done', summary: 'Fait' })
  expect(toSession({ ...base, turnWrapUp: { description: 'Bilan' }, postTurnSummary: { status_category: 'blocked', status_detail: 'x' } }).run.summary).toBe('Bilan')
  expect(toSession({ ...base, error: 'coupé' }).run).toEqual({ sessionId: 'local_1', startedAt: NOW, status: 'failed', summary: 'coupé', ask: { kind: 'failure', text: 'coupé' } })
  expect(toSession(base).run.status).toBe('unknown')
})

test('local runs come from the session files, and only what is needed is read', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', () => ({}))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  const session = (id: string, createdAt: number, summary: string) => JSON.stringify({
    sessionId: `local_${id}`, cliSessionId: id, createdAt, padding: 'x'.repeat(50_000), scheduledTaskId: 'a',
    postTurnSummary: { status_category: 'completed', status_detail: summary },
  })
  const { reads } = mac(on, [entry()], { files: {
    [`${STORE}/local_old.json`]: session('old', NOW - 48 * HOUR, 'Bilan ancien'),
    [`${STORE}/local_new.json`]: session('new', NOW - HOUR, 'Bilan récent'),
    [`${STORE}/local_chat.json`]: JSON.stringify({ sessionId: 'local_chat', padding: 'x'.repeat(50_000) }),
    [`${STORE}/local_broken.json`]: `{"createdAt": 1, "scheduledTaskId": "a", `,
    '/Users/me/.claude/sessions/12.json': JSON.stringify({ sessionId: 'new', status: 'busy', statusUpdatedAt: NOW - HOUR }),
    '/Users/me/.claude/sessions/13.json': JSON.stringify({ sessionId: 'old', status: 'busy', statusUpdatedAt: NOW - 24 * HOUR }),
    '/Users/me/.claude/sessions/12.abc.key': 'private',
  } })
  on('tool.call', () => ({ deny: 'hors ligne' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: 'Sessions illisibles : 1' })).toBeDefined()
  await ui.press({ key: 'task-local:a' })
  await clock.settle()
  expect(await ui.find({ type: 'Text', text: 'Bilan récent' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Bilan ancien' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: `${CATALOGS.fr.run.running}` })).toBeDefined()
  // Ni les clés, ni la suite des réglages de l'app, ni une conversation ordinaire en entier.
  expect(reads.some(read => read.path.endsWith('.key'))).toBe(false)
  expect(reads.filter(read => read.path.endsWith('config.json')).every(read => read.length === 128)).toBe(true)
  expect(reads.filter(read => read.path.endsWith('local_chat.json')).every(read => read.length !== undefined)).toBe(true)
  await ui.unmount()
})

test('the folders of the former file are taken over, and a change made meanwhile is kept', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', () => ({}))
  on('ui.toast', () => ({ value: undefined }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  // Une autre session enregistre entre la lecture et l'écriture : le premier essai est refusé.
  let isTaken = false
  const { files, store, saved } = mac(on, [entry()], { beforeSave: () => {
    if (isTaken) return
    isTaken = true
    store.set('layout', { value: { ...layout, hub: 'Autre' }, version: 7 })
  } })
  on('tool.call', () => ({ deny: 'hors ligne' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // Rien n'est encore enregistré : l'arbre vient du fichier.
  expect(saved()).toBeUndefined()
  expect(await ui.find({ key: 'folder-alpha' })).toBeDefined()
  await ui.input({ key: 'new-folder', text: 'Neuf' })
  await clock.settle()
  expect([saved()?.hub, saved()?.folders.map(folder => folder.id)]).toEqual(['Autre', ['work', 'alpha', 'neuf']])
  expect(files.get(LAYOUT)).toBe(JSON.stringify(layout))
  await ui.unmount()
})

test('a damaged former file is reported, never replaced by an empty tree', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const toasts: string[] = []
  on('ui.toast', (_, e) => { toasts.push(String((e as { text?: string }).text)); return { value: undefined } as never })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  const { saved } = mac(on, [entry()], { files: { [LAYOUT]: '{"folders": [' } })
  on('tool.call', () => ({ deny: 'hors ligne' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /JSON/ })).toBeDefined()
  await ui.input({ key: 'new-folder', text: 'Neuf' })
  await clock.settle()
  expect(toasts.length).toBe(1)
  expect(saved()).toBeUndefined()
  await ui.unmount()
})

describe('attention', () => {
  const base = { sessionId: 'local_1', cliSessionId: 'c1', createdAt: NOW }
  const askOf = (raw: Record<string, unknown>) => toSession({ ...base, ...raw }).run.ask

  test('a session asks until it is answered or archived', () => {
    const blocked = { postTurnSummary: { status_category: 'blocked', status_detail: 'Bilan', needs_action: 'Quel devis ?' } }
    expect(askOf(blocked)).toEqual({ kind: 'question', text: 'Quel devis ?' })
    expect(askOf({ postTurnSummary: { status_category: 'completed', status_detail: 'Bilan', asks_user: true } })).toEqual({ kind: 'question', text: 'Bilan' })
    expect(askOf({ error: 'coupé' })).toEqual({ kind: 'failure', text: 'coupé' })
    expect(askOf({ ...blocked, isArchived: true })).toBeUndefined()
    expect(askOf({ postTurnSummary: { status_category: 'completed', status_detail: 'Bilan', needs_action: '' } })).toBeUndefined()
  })
  test('an open session tells a question from an approval', () => {
    const live = (state: Record<string, unknown>) => liveOf(JSON.stringify({ sessionId: 'c1', statusUpdatedAt: NOW, ...state }), NOW)?.state
    expect(live({ status: 'waiting', waitingFor: 'permission prompt' })).toBe('permission')
    expect(live({ status: 'waiting', waitingFor: 'input needed' })).toBe('question')
    expect(live({ status: 'busy' })).toBe('busy')
    expect(live({ status: 'idle' })).toBeUndefined()
  })
  test('an old question fades, and a failure ends with the next run', () => {
    const run = (hours: number, ask?: Run['ask']): Run => ({ sessionId: `local_${hours}`, startedAt: NOW - hours * HOUR, status: 'done', summary: null, ...(ask ? { ask } : {}) })
    const question = { kind: 'question', text: null } as const
    const failure = { kind: 'failure', text: null } as const
    expect(pendingRun(task({ runs: [run(1), run(25, question)] }), NOW)?.sessionId).toBe('local_25')
    expect(pendingRun(task({ runs: [run(200, question)] }), NOW)).toBe(null)
    expect(pendingRun(task({ runs: [run(1, failure)] }), NOW)?.sessionId).toBe('local_1')
    expect(pendingRun(task({ runs: [run(1), run(25, failure)] }), NOW)).toBe(null)
    expect(statusOf(task({ isEnabled: false, cron: null, runs: [run(1, question)] }), NOW)).toBe('waiting')
  })
  test('a cloud run that could not start asks for a look', () => {
    const raw = { id: 'trig_1', name: 'Veille', enabled: true, cron_expression: '0 9 * * *' }
    const last = (status: string) => toTask({ ...raw, last_run: { fired_at: '2026-12-28T05:00:00Z', session_id: 'cse_1', status } }, NOW)?.runs[0]?.ask
    expect(last('ROUTINE_RUN_STATUS_FAILED')).toEqual({ kind: 'failure', text: null })
    expect(last('ROUTINE_RUN_STATUS_SUCCEEDED')).toBeUndefined()
  })
})

test('a task that waits stands above the tree, and its button opens the right session', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', () => ({}))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  const opened: string[] = []
  on('process.run', (_, e) => {
    opened.push(e.argv.join(' '))
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const session = (id: string, owner: string, createdAt: number, turn: Record<string, unknown>) =>
    JSON.stringify({ sessionId: `local_${id}`, cliSessionId: id, createdAt, postTurnSummary: turn, scheduledTaskId: owner })
  const asks = { status_category: 'blocked', status_detail: 'Bilan', needs_action: 'Quel devis ?' }
  const { files } = mac(on, [entry(), entry({ id: 'once', displayName: 'Ponctuelle', cronExpression: '', enabled: false }), entry({ id: 'calm', displayName: 'Calme' })], { files: {
    [`${STORE}/local_new.json`]: session('new', 'a', NOW - HOUR, { status_category: 'completed', status_detail: 'Fait' }),
    [`${STORE}/local_asks.json`]: session('asks', 'a', NOW - 25 * HOUR, asks),
    [`${STORE}/local_once.json`]: session('once', 'once', NOW - 2 * HOUR, { status_category: 'completed', status_detail: 'Fait' }),
    [`${STORE}/local_calm.json`]: session('calm', 'calm', NOW - HOUR, asks),
    '/Users/me/.claude/sessions/12.json': JSON.stringify({ sessionId: 'once', status: 'waiting', waitingFor: 'permission prompt', statusUpdatedAt: NOW - HOUR }),
    '/Users/me/.claude/sessions/13.json': JSON.stringify({ sessionId: 'calm', status: 'busy', statusUpdatedAt: NOW }),
  } })
  on('tool.call', () => ({ deny: 'hors ligne' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  for (const surface of ['terminal', 'vscode', 'mobile'] as const) {
    const other = await $.ui.mount({ ...PANE, surface })
    expect(await other.find({ key: 'attention-local:a' })).toBeDefined()
    await other.unmount()
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: 'À traiter (2)' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Quel devis ?' })).toBeDefined()
  expect(await ui.find({ key: 'attention-local:calm' })).toBeUndefined()
  // Terminée, donc masquée d'habitude : la demande la garde dans l'arbre.
  expect(await ui.find({ key: 'task-local:once' })).toBeDefined()
  await ui.press({ key: 'attention-local:a' })
  await ui.press({ key: 'attention-local:once' })
  await ui.press({ key: 'task-local:a' })
  await ui.press({ key: 'answer' })
  expect(opened).toEqual(['asks', 'once', 'asks'].map(id => `/usr/bin/open claude://claude.ai/epitaxy/local_${id}`))
  await ui.press({ key: 'close' })
  // Archiver la session la range : la demande disparaît à la lecture suivante.
  files.set(`${STORE}/local_asks.json`, JSON.stringify({ ...JSON.parse(files.get(`${STORE}/local_asks.json`) ?? '{}'), isArchived: true }))
  files.delete('/Users/me/.claude/sessions/12.json')
  await ui.press({ key: 'refresh' })
  await clock.settle()
  expect(await ui.find({ key: 'attention' })).toBeUndefined()
  await ui.unmount()
})

test('a hidden task leaves the tree until it is put back, and still asks for attention', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', () => ({}))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  const opened: string[] = []
  on('process.run', (_, e) => {
    opened.push(e.argv.join(' '))
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const { files } = mac(on, [entry(), entry({ id: 'calm', displayName: 'Calme' })])
  on('tool.call', () => ({ deny: 'hors ligne' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // Les durées suivent l'horloge sans relire la moindre tâche.
  expect(await ui.find({ type: 'Text', text: 'dans 17 h 30 min' })).toBeDefined()
  await clock.advance(60_000)
  expect(await ui.find({ type: 'Text', text: 'dans 17 h 29 min' })).toBeDefined()
  expect(await ui.find({ key: 'hidden' })).toBeUndefined()
  await ui.press({ key: 'configure-local:a' })
  expect(opened).toEqual(['/usr/bin/open claude://claude.ai/epitaxy/scheduled/a'])
  await ui.press({ key: 'conceal-local:a' })
  await clock.settle()
  expect(await ui.find({ key: 'task-local:a' })).toBeUndefined()
  expect(await ui.find({ key: 'task-local:calm' })).toBeDefined()
  // Cachée, mais bloquée sur une question : elle reste signalée au-dessus de l'arbre.
  files.set(`${STORE}/local_asks.json`, JSON.stringify({ sessionId: 'local_asks', cliSessionId: 'asks', createdAt: NOW - HOUR, scheduledTaskId: 'a', postTurnSummary: { status_category: 'blocked', status_detail: 'Bilan', needs_action: 'Quel devis ?' } }))
  await ui.press({ key: 'refresh' })
  await clock.settle()
  expect(await ui.find({ key: 'attention-local:a' })).toBeDefined()
  expect(await ui.find({ key: 'task-local:a' })).toBeUndefined()
  await ui.press({ key: 'hidden' })
  await ui.press({ key: 'restore-local:a' })
  await clock.settle()
  expect(await ui.find({ key: 'hidden' })).toBeUndefined()
  expect(await ui.find({ key: 'task-local:a' })).toBeDefined()
  // Le même choix depuis la fiche.
  await ui.press({ key: 'task-local:calm' })
  await ui.press({ key: 'conceal' })
  await clock.settle()
  await ui.press({ key: 'close' })
  expect(await ui.find({ key: 'task-local:calm' })).toBeUndefined()
  await ui.unmount()
})

test('a missed run can be marked as expected from its card or its details, and the alert put back', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', () => ({}))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  const { saved } = mac(on, [LATE, entry({ missedRunScanFloor: new Date(NOW - HOUR).toISOString(), cronExpression: '6 10 * * *' })])
  on('tool.call', () => ({ deny: 'hors ligne' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // L'horaire de cette tâche a changé après son passage : rien n'a été manqué.
  expect(await ui.find({ key: 'excuse-local:a' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '1 à vérifier' })).toBeDefined()
  await ui.press({ key: 'excuse-local:late' })
  await clock.settle()
  expect(saved()?.excused).toEqual({ 'local:late': Date.UTC(2026, 11, 28, 5) })
  expect(await ui.find({ key: 'excuse-local:late' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '1 à vérifier' })).toBeUndefined()
  await ui.press({ key: 'task-local:late' })
  await ui.press({ key: 'accuse' })
  await clock.settle()
  expect(await ui.find({ key: 'excuse-local:late' })).toBeDefined()
  await ui.press({ key: 'excuse' })
  await clock.settle()
  expect(await ui.find({ key: 'accuse' })).toBeDefined()
  expect(await ui.find({ key: 'excuse-local:late' })).toBeUndefined()
  await ui.unmount()
})

test('the panel expands again after the app shrank it by itself', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  // Comme le moteur : l'app n'apprend que ce qui change.
  const told: string[] = []
  let seat = 'dock'
  on('ui.open', (_, e) => {
    const asked = e.placement ?? 'dock'
    if (asked !== seat) told.push(asked)
    seat = asked
    return { value: { isPlaced: true } }
  })
  on('ui.scroll', () => ({}))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  mac(on, [entry()])
  on('tool.call', () => ({ deny: 'hors ligne' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'expand' })
  expect(told).toEqual(['full'])
  // Retour sur la session : le panneau est de nouveau réduit, le moteur le croit agrandi.
  await ui.press({ key: 'expand' })
  expect(told).toEqual(['full', 'dock', 'full'])
  await ui.unmount()
})

test('the expanded panel keeps its content off the edges, the docked one leaves that to the app', async ($, on) => {
  on('command.register', () => ({ value: { command: 'task-tree' } }))
  on('ui.panes', () => ({ value: UP }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: NOW })
  mac(on, [entry(), entry({ id: 'other', displayName: 'Autre', cwd: '/Users/me/work/alpha' })])
  on('tool.call', () => ({ deny: 'hors ligne' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const paddings = async (placement: 'dock' | 'full') => {
    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 160, placement }, surface: 'desktop' })
    const tree = JSON.stringify(await ui.find({ type: 'Box' }))
    await ui.unmount()
    return tree
  }
  expect(await paddings('full')).toContain('"paddingX":3,"paddingY":2')
  expect(await paddings('dock')).toContain('"paddingX":0,"paddingY":0')
})
