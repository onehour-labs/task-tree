import type { Task } from '../types'
import { allTasks } from './model'
import type { Node } from './model'

/** Rectangle en cellules : `x` et `w` en colonnes, `y` et `h` en lignes. */
export type Area = { x: number; y: number; w: number; h: number }
/** `isStacked` : les deux passages l'un sous l'autre, faute de place côte à côte. */
export type Card = Area & { task: Task; title: string; lines: number; isStacked: boolean; color: string }
export type Heading = Area & { node: Node; count: number; color: string; isRoot: boolean }
export type Point = { x: number; y: number }
/** Une liaison : en coude arrondi, d'abord vers le bas, ou en courbe souple entre le centre et un dossier. */
export type Wire = { kind: 'elbow' | 'curve'; from: Point; to: Point; color: string }
export type TaskMap = { w: number; h: number; isWide: boolean; hub: Area; cards: Card[]; headings: Heading[]; wires: Wire[] }
/** Ce que l'arbre doit savoir des textes : noms de dossiers, nom du centre, longueur des deux passages et nombre de boutons visibles d'une tâche. */
export type Texts = { labels: string[]; hub: string; timesLength: (task: Task) => number; toolCount: (task: Task) => number }

/** En dessous, une seule colonne sous le centre ; au-dessus, une aile de chaque côté. */
export const WIDE_FROM = 120
const HUB = { w: 20, h: 3.4 }
const MAX_HUB = 34
/** Place laissée à l'anneau dessiné autour du centre. */
const HALO = { x: 0.8, y: 0.35 }
const HEADING_HEIGHT = 1.8
/** Marges, répétition et passages ; le titre s'y ajoute, une ligne à la fois. */
const CARD_HEIGHT = 2.8
/** Une ligne de petit texte. */
const SMALL_LINE = 0.8
const CARD_GAP = 0.55
const BRANCH_GAP = 1.4
const INDENT = 3
/** Retrait du trait vertical sous un dossier. */
const TRUNK = 1.4
/** Place prise dans une carte par l'icône et les marges, puis par chaque bouton à côté du titre. */
const TITLE_CHROME = 8.4
export const TOOL_WIDTH = 3
const TIMES_CHROME = 9.4
/** Largeur moyenne d'une lettre, en colonnes : majorants mesurés sur la police de l'app. */
const LETTER = 0.92
const SMALL_LETTER = 0.76
/** Écart entre le centre et les ailes. */
const MIN_GUTTER = 8
const MAX_GUTTER = 16
/** Retrait des dossiers sous le centre, en une colonne. */
const SPINE = { x: 2.4, w: 5 }
const MAX_WING = 50
const MAX_COLUMN = 76

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Retire du titre le nom d'un dossier, déjà lisible dans l'arbre. */
export const shortTitle = (title: string, folders: string[]): string => {
  const prefix = folders.find(label => title.toLowerCase().startsWith(`${label.toLowerCase()} : `))
  return prefix === undefined ? title : capitalize(title.slice(prefix.length + 3))
}

type Branch = { h: number; anchor: number; cards: Card[]; headings: Heading[]; wires: Wire[] }

const shift = ({ x, y }: Point, dx: number, dy: number): Point => ({ x: x + dx, y: y + dy })
const moveArea = <T extends Area>(area: T, dx: number, dy: number): T => ({ ...area, x: area.x + dx, y: area.y + dy })
const moveWire = (wire: Wire, dx: number, dy: number): Wire => ({ ...wire, from: shift(wire.from, dx, dy), to: shift(wire.to, dx, dy) })

/** Une branche, le bord côté centre à gauche. L'aile gauche la retourne ensuite. */
const layBranch = (node: Node, width: number, texts: Texts, depth = 0): Branch => {
  const x = depth * INDENT
  const room = width - x
  const count = allTasks(node).length
  const heading: Heading = {
    x, y: 0, w: Math.min(room, node.folder.label.length * LETTER + String(count).length + 5), h: HEADING_HEIGHT, node, count, color: node.color, isRoot: depth === 0,
  }
  const branch: Branch = { h: HEADING_HEIGHT, anchor: HEADING_HEIGHT / 2, cards: [], headings: [heading], wires: [] }
  const join = (anchor: number) => branch.wires.push({ kind: 'elbow', from: { x: x + TRUNK, y: HEADING_HEIGHT }, to: { x: x + INDENT, y: anchor }, color: node.color })
  for (const task of node.tasks) {
    const w = room - INDENT
    const title = shortTitle(task.title, texts.labels)
    const lines = title.length * LETTER > w - TITLE_CHROME - TOOL_WIDTH * texts.toolCount(task) ? 2 : 1
    const isStacked = texts.timesLength(task) * SMALL_LETTER > w - TIMES_CHROME
    const card: Card = { x: x + INDENT, y: branch.h + CARD_GAP, w, h: CARD_HEIGHT + lines + (isStacked ? SMALL_LINE : 0), task, title, lines, isStacked, color: node.color }
    branch.cards.push(card)
    join(card.y + card.h / 2)
    branch.h = card.y + card.h
  }
  for (const child of node.children) {
    const inner = layBranch(child, width, texts, depth + 1)
    const top = branch.h + CARD_GAP * 1.6
    branch.cards.push(...inner.cards.map(card => moveArea(card, 0, top)))
    branch.headings.push(...inner.headings.map(one => moveArea(one, 0, top)))
    branch.wires.push(...inner.wires.map(wire => moveWire(wire, 0, top)))
    join(top + inner.anchor)
    branch.h = top + inner.h
  }
  return branch
}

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
  map.cards.push(...branch.cards.map(card => moveArea(card, x, y)))
  map.headings.push(...branch.headings.map(one => moveArea(one, x, y)))
  map.wires.push(...branch.wires.map(wire => moveWire(wire, x, y)))
}

const layColumn = (roots: Node[], columns: number, texts: Texts, hubWidth: number): TaskMap => {
  const w = Math.min(columns, MAX_COLUMN)
  const hub: Area = { ...HALO, w: hubWidth, h: HUB.h }
  const map: TaskMap = { w, h: hub.h + 2 * HALO.y, isWide: false, hub, cards: [], headings: [], wires: [] }
  const stems: Wire[] = []
  for (const root of roots) {
    const branch = layBranch(root, w - SPINE.w, texts)
    const y = map.h + BRANCH_GAP
    stems.push({ kind: 'elbow', from: { x: SPINE.x, y: hub.y + hub.h + HALO.y / 2 }, to: { x: SPINE.w, y: y + branch.anchor }, color: root.color })
    place(map, branch, SPINE.w, y)
    map.h = y + branch.h
  }
  // Un seul tronc : dessiné du plus long au plus court, il prend la couleur du dossier suivant.
  map.wires.unshift(...stems.reverse())
  return map
}

const layWings = (roots: Node[], columns: number, texts: Texts, hubWidth: number): TaskMap => {
  const gutter = Math.min(MAX_GUTTER, Math.max(MIN_GUTTER, (columns - hubWidth) / 2 - MAX_WING))
  const wing = Math.min(MAX_WING, (columns - hubWidth) / 2 - gutter)
  const [left, right] = split(roots.map(root => layBranch(root, wing, texts)))
  const w = 2 * (wing + gutter) + hubWidth
  const h = Math.max(heightOf(left), heightOf(right), HUB.h + 2 * HALO.y)
  const hub: Area = { x: wing + gutter, y: (h - HUB.h) / 2, w: hubWidth, h: HUB.h }
  const map: TaskMap = { w, h, isWide: true, hub, cards: [], headings: [], wires: [] }
  const lay = (branches: Branch[], isLeft: boolean) => {
    const start = hub.x + hub.w
    const side: TaskMap = { ...map, cards: [], headings: [], wires: [] }
    let y = (h - heightOf(branches)) / 2
    branches.forEach((branch, index) => {
      place(side, branch, start + gutter, y)
      // Les courbes sortent du centre dans l'ordre des dossiers : elles ne se croisent pas.
      const exit = hub.y + (hub.h * (index + 1)) / (branches.length + 1)
      const color = branch.headings[0]?.color ?? ''
      side.wires.push({ kind: 'curve', from: { x: start + HALO.x / 2, y: exit }, to: { x: start + gutter, y: y + branch.anchor }, color })
      y += branch.h + BRANCH_GAP
    })
    const flip = <T extends Area>(area: T): T => (isLeft ? { ...area, x: w - area.x - area.w } : area)
    const flipPoint = (point: Point): Point => (isLeft ? { ...point, x: w - point.x } : point)
    map.cards.push(...side.cards.map(flip))
    map.headings.push(...side.headings.map(flip))
    map.wires.push(...side.wires.map(wire => ({ ...wire, from: flipPoint(wire.from), to: flipPoint(wire.to) })))
  }
  lay(left, true)
  lay(right, false)
  return map
}

/** Place tout l'arbre dans la largeur donnée, en cellules. */
export const layMap = (roots: Node[], columns: number, texts: Texts): TaskMap => {
  const hubWidth = Math.min(MAX_HUB, Math.max(HUB.w, texts.hub.length * LETTER + 5))
  return columns >= WIDE_FROM && roots.length > 1 ? layWings(roots, columns, texts, hubWidth) : layColumn(roots, Math.max(36, columns), texts, hubWidth)
}
