import type { Task } from '../types'
import { allTasks } from './model'
import type { Node } from './model'

/** Rectangle en cellules : `x` et `w` en colonnes, `y` et `h` en lignes. */
export type Area = { x: number; y: number; w: number; h: number }
export type Card = Area & { task: Task; title: string; lines: number; color: string }
export type Heading = Area & { node: Node; count: number; color: string }
/**
 * Un coude : le trait suit deux bords du rectangle et tourne dans l'angle
 * donné. Deux coudes bout à bout font un trait en S.
 */
export type Bend = Area & { corner: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'; color: string }
export type TaskMap = { w: number; h: number; isWide: boolean; hub: Area; cards: Card[]; headings: Heading[]; bends: Bend[] }

/** En dessous, une seule colonne sous le centre ; au-dessus, une aile de chaque côté. */
export const WIDE_FROM = 120
const HUB = { w: 20, h: 3.4 }
const MAX_HUB = 34
const HEADING_HEIGHT = 1.8
const CARD_HEIGHT = 2.7
const CARD_GAP = 0.45
const BRANCH_GAP = 1.1
const INDENT = 3
/** Retrait du trait vertical sous un dossier. */
const TRUNK = 1.4
const LANE = 1.3
/** Épaisseur du trait (2 px), en colonnes et en lignes. */
const STROKE = { w: 0.238, h: 0.1 }
/** Hauteur nécessaire à un angle arrondi. */
const BEND_ROOM = 0.6
/** Place prise dans une carte par l'icône et les marges. */
const CARD_CHROME = 6.4
/** Largeur moyenne d'une lettre de titre, en colonnes : majorant mesuré sur la police de l'app. */
const LETTER = 0.92
const MAX_WING = 50
const MAX_COLUMN = 76

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Retire du titre le nom d'un dossier, déjà lisible dans l'arbre. */
export const shortTitle = (title: string, folders: string[]): string => {
  const prefix = folders.find(label => title.toLowerCase().startsWith(`${label.toLowerCase()} : `))
  return prefix === undefined ? title : capitalize(title.slice(prefix.length + 3))
}

type Branch = { h: number; anchor: number; cards: Card[]; headings: Heading[]; bends: Bend[] }

/** Une branche, le bord côté centre à gauche. `flip` la retourne ensuite pour l'aile gauche. */
const layBranch = (node: Node, width: number, labels: string[], depth = 0): Branch => {
  const x = depth * INDENT
  const room = width - x
  const count = allTasks(node).length
  const heading: Heading = { x, y: 0, w: Math.min(room, node.folder.label.length + String(count).length + 6), h: HEADING_HEIGHT, node, count, color: node.color }
  const branch: Branch = { h: HEADING_HEIGHT, anchor: HEADING_HEIGHT / 2, cards: [], headings: [heading], bends: [] }
  const join = (anchor: number) => branch.bends.push({
    x: x + TRUNK, y: HEADING_HEIGHT, w: INDENT - TRUNK, h: anchor - HEADING_HEIGHT + STROKE.h / 2, corner: 'bottom-left', color: node.color,
  })
  for (const task of node.tasks) {
    const w = room - INDENT
    const title = shortTitle(task.title, labels)
    const lines = title.length * LETTER > w - CARD_CHROME ? 2 : 1
    const card: Card = { x: x + INDENT, y: branch.h + CARD_GAP, w, h: CARD_HEIGHT + lines - 1, task, title, lines, color: node.color }
    branch.cards.push(card)
    join(card.y + card.h / 2)
    branch.h = card.y + card.h
  }
  for (const child of node.children) {
    const inner = layBranch(child, width, labels, depth + 1)
    const top = branch.h + CARD_GAP * 1.6
    const drop = <T extends Area>(area: T): T => ({ ...area, y: area.y + top })
    branch.cards.push(...inner.cards.map(drop))
    branch.headings.push(...inner.headings.map(drop))
    branch.bends.push(...inner.bends.map(drop))
    join(top + inner.anchor)
    branch.h = top + inner.h
  }
  return branch
}

const MIRROR = { 'top-left': 'top-right', 'top-right': 'top-left', 'bottom-left': 'bottom-right', 'bottom-right': 'bottom-left' } as const

const heightOf = (branches: Branch[]) => branches.reduce((sum, branch) => sum + branch.h, 0) + Math.max(0, branches.length - 1) * BRANCH_GAP

/** Répartit les branches sur deux ailes de hauteurs proches, sans changer leur ordre. */
const split = (branches: Branch[]): [Branch[], Branch[]] => {
  const right = new Set<Branch>()
  let balance = 0
  for (const branch of [...branches].sort((a, b) => b.h - a.h)) {
    if (balance <= 0) right.add(branch)
    balance += balance <= 0 ? branch.h : -branch.h
  }
  return [branches.filter(branch => !right.has(branch)), branches.filter(branch => right.has(branch))]
}

const place = (map: TaskMap, branch: Branch, x: number, y: number) => {
  const move = <T extends Area>(area: T): T => ({ ...area, x: area.x + x, y: area.y + y })
  map.cards.push(...branch.cards.map(move))
  map.headings.push(...branch.headings.map(move))
  map.bends.push(...branch.bends.map(move))
}

const layColumn = (roots: Node[], columns: number, labels: string[], hubWidth: number): TaskMap => {
  const w = Math.min(columns, MAX_COLUMN)
  const gutter = roots.length * LANE + 2
  const map: TaskMap = { w, h: HUB.h, isWide: false, hub: { x: 0, y: 0, w: Math.max(hubWidth, gutter + 2), h: HUB.h }, cards: [], headings: [], bends: [] }
  roots.forEach((root, index) => {
    const branch = layBranch(root, w - gutter, labels)
    const y = map.h + BRANCH_GAP
    // La branche la plus lointaine prend la voie de gauche : aucun trait n'en croise un autre.
    const lane = 1 + (roots.length - 1 - index) * LANE
    map.bends.push({ x: lane, y: HUB.h, w: gutter - lane, h: y + branch.anchor - HUB.h + STROKE.h / 2, corner: 'bottom-left', color: root.color })
    place(map, branch, gutter, y)
    map.h = y + branch.h
  })
  return map
}

const layWings = (roots: Node[], columns: number, labels: string[], hubWidth: number): TaskMap => {
  const gutter = Math.ceil(roots.length / 2 + 1) * LANE + 4
  const wing = Math.min(MAX_WING, (columns - hubWidth) / 2 - gutter)
  const [left, right] = split(roots.map(root => layBranch(root, wing, labels)))
  const w = 2 * (wing + gutter) + hubWidth
  const h = Math.max(heightOf(left), heightOf(right), HUB.h)
  const hub: Area = { x: wing + gutter, y: (h - HUB.h) / 2, w: hubWidth, h: HUB.h }
  const map: TaskMap = { w, h, isWide: true, hub, cards: [], headings: [], bends: [] }
  const lay = (branches: Branch[], isLeft: boolean) => {
    const start = hub.x + hub.w
    const side: TaskMap = { ...map, cards: [], headings: [], bends: [] }
    let y = (h - heightOf(branches)) / 2
    const ends = branches.map(branch => {
      place(side, branch, start + gutter, y)
      const end = y + branch.anchor
      y += branch.h + BRANCH_GAP
      return end
    })
    const middle = hub.y + hub.h / 2
    const above = ends.filter(end => end < middle).length
    ends.forEach((end, index) => {
      // Les traits sortent du centre dans l'ordre des branches ; les plus lointaines tournent les premières.
      const exit = hub.y + (hub.h * (index + 1)) / (ends.length + 1)
      const lane = start + 2 + (index < above ? index : ends.length - 1 - index) * LANE
      const color = branches[index]?.headings[0]?.color ?? ''
      const isNear = Math.abs(end - exit) < BEND_ROOM && end > hub.y + 0.2 && end < hub.y + hub.h - 0.2
      if (isNear) {
        side.bends.push({ x: start, y: end - STROKE.h / 2, w: gutter, h: STROKE.h, corner: 'top-left', color })
        return
      }
      const isUp = end < exit
      const top = Math.min(end, exit) - STROKE.h / 2
      const length = Math.abs(end - exit) + STROKE.h
      // Le raccord des deux coudes se cache près du centre, pas au milieu du trait.
      const near = Math.min(length / 2, BEND_ROOM)
      const far = length - near
      side.bends.push(
        { x: start, w: lane - start + STROKE.w / 2, h: near, y: isUp ? top + far : top, corner: isUp ? 'bottom-right' : 'top-right', color },
        { x: lane - STROKE.w / 2, w: start + gutter - lane + STROKE.w / 2, h: far, y: isUp ? top : top + near, corner: isUp ? 'top-left' : 'bottom-left', color },
      )
    })
    const flip = <T extends Area>(area: T): T => (isLeft ? { ...area, x: w - area.x - area.w } : area)
    map.cards.push(...side.cards.map(flip))
    map.headings.push(...side.headings.map(flip))
    map.bends.push(...side.bends.map(bend => ({ ...flip(bend), corner: isLeft ? MIRROR[bend.corner] : bend.corner })))
  }
  lay(left, true)
  lay(right, false)
  return map
}

/** Place tout l'arbre dans la largeur donnée, en cellules. */
export const layMap = (roots: Node[], columns: number, labels: string[], hub = ''): TaskMap => {
  const hubWidth = Math.min(MAX_HUB, Math.max(HUB.w, hub.length * LETTER + 5))
  return columns >= WIDE_FROM && roots.length > 1 ? layWings(roots, columns, labels, hubWidth) : layColumn(roots, Math.max(36, columns), labels, hubWidth)
}
