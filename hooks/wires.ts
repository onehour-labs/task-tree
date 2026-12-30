import type { Area, TaskMap, Wire } from './map'

/** Cellule de texte de l'app, en pixels : une image prend la largeur de sa zone, et sa hauteur suit ce rapport. */
const CELL = { w: 8.4, h: 20 }
const STROKE = 2
const PLAIN = '#7d8590'

export type Drawing = { key: string; area: Area; source: string }

const x = (columns: number) => Number((columns * CELL.w).toFixed(1))
const y = (rows: number) => Number((rows * CELL.h).toFixed(1))

const image = ({ w, h }: Area, colors: string, shapes: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x(w)} ${y(h)}" fill="none" stroke-width="${STROKE}" stroke-linecap="round"><defs>${colors}</defs>${shapes}</svg>`

/** Place laissée au trait au-dessus et au-dessous d'une courbe. */
const ROOM = 0.1

const drawCurve = ({ from, to, color }: Wire, index: number): Drawing => {
  const area = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y) - ROOM, w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) + 2 * ROOM }
  const [startX, startY, endX, endY] = [x(from.x - area.x), y(from.y - area.y), x(to.x - area.x), y(to.y - area.y)]
  const middle = Number(((startX + endX) / 2).toFixed(1))
  return {
    key: `curve-${index}`,
    area,
    source: image(
      area,
      `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${startX}" y1="0" x2="${endX}" y2="0"><stop stop-color="${color}" stop-opacity=".3"/><stop offset="1" stop-color="${color}"/></linearGradient>`,
      `<path stroke="url(#g)" d="M${startX} ${startY}C${middle} ${startY} ${middle} ${endY} ${endX} ${endY}"/>`,
    ),
  }
}

/** L'anneau du centre, aux couleurs des dossiers qui en partent. */
const drawRing = ({ hub, headings }: TaskMap): Drawing => {
  const area = { x: hub.x - 0.6, y: hub.y - 0.25, w: hub.w + 1.2, h: hub.h + 0.5 }
  const colors = [...new Set(headings.filter(one => one.isRoot).map(one => one.color))]
  const stops = (colors.length > 0 ? colors : [PLAIN])
    .map((color, index, all) => `<stop offset="${(index / Math.max(1, all.length - 1)).toFixed(2)}" stop-color="${color}"/>`).join('')
  return {
    key: 'ring',
    area,
    source: image(area, `<linearGradient id="g">${stops}</linearGradient>`, `<rect x="1" y="1" width="${(x(area.w) - 2).toFixed(1)}" height="${(y(area.h) - 2).toFixed(1)}" rx="16" stroke="url(#g)"/>`),
  }
}

/** Ce que des boîtes ne savent pas dessiner. Une image par courbe : si la police de l'app change, l'écart reste local. */
export const drawings = (map: TaskMap): Drawing[] => [...map.wires.filter(wire => wire.kind === 'curve').map(drawCurve), drawRing(map)]
