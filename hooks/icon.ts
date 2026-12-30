import type { Origin } from '../types'
import type { Status } from './model'

/** Une image n'a pas accès aux couleurs du thème : ces teintes se lisent en clair comme en sombre. */
const TINT: Partial<Record<Status, string>> = { waiting: '#c98a1b', running: '#3f9b57', late: '#d14d41', paused: '#8b8d98', done: '#8b8d98' }
const NEUTRAL = '#7d8590'

const SHAPE: Record<Origin | 'any', string> = {
  cloud: '<path d="M4.6 12.8h6.9a2.9 2.9 0 0 0 .5-5.75 4.1 4.1 0 0 0-7.9-.55A3.2 3.2 0 0 0 4.6 12.8z"/>',
  local: '<rect x="3" y="3.2" width="10" height="7.2" rx="1.3"/><path d="M1.4 13h13.2"/>',
  any: '<circle cx="8" cy="8" r="4.2"/>',
}

/** Une tâche en cours respire doucement, sauf si le Mac demande moins d'animations. */
const PULSE = '<style>@media (prefers-reduced-motion:no-preference){path,rect,circle{animation:p 1.1s ease-in-out infinite alternate}}@keyframes p{to{opacity:.35}}</style>'

const draw = (content: string, paint: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" ${paint} stroke-linecap="round" stroke-linejoin="round">${content}</svg>`

/** Nuage ou ordinateur ; plein si la tâche revient, vide si elle ne part qu'une fois. */
export const taskIcon = (origin: Origin | 'any', status: Status, color: string = NEUTRAL): string => {
  const tint = TINT[status] ?? color
  const fill = status === 'planned' || status === 'done' ? 'none' : tint
  return draw(`${status === 'running' ? PULSE : ''}${SHAPE[origin]}`, `fill="${fill}" stroke="${tint}" stroke-width="1.6"`)
}

const GEAR = '<path d="M6.55 3.32L6.88 1.50L9.12 1.50L9.45 3.32L10.29 3.67L11.81 2.61L13.39 4.19L12.33 5.71L12.68 6.55L14.50 6.88L14.50 9.12L12.68 9.45L12.33 10.29L13.39 11.81L11.81 13.39L10.29 12.33L9.45 12.68L9.12 14.50L6.88 14.50L6.55 12.68L5.71 12.33L4.19 13.39L2.61 11.81L3.67 10.29L3.32 9.45L1.50 9.12L1.50 6.88L3.32 6.55L3.67 5.71L2.61 4.19L4.19 2.61L5.71 3.67z"/><circle cx="8" cy="8" r="2.1"/>'
const EYE = '<path d="M1.6 8S3.9 3.7 8 3.7 14.4 8 14.4 8 12.1 12.3 8 12.3 1.6 8 1.6 8z"/><circle cx="8" cy="8" r="1.9"/>'
const TOOLS = {
  configure: GEAR,
  excuse: '<circle cx="8" cy="8" r="6.3"/><path d="M5.2 8.3l2 2 3.7-4.2"/>',
  hide: `${EYE}<path d="M2.6 13.4L13.4 2.6"/>`,
  show: EYE,
}

/** Petit dessin d'un bouton de carte. */
export const toolIcon = (tool: keyof typeof TOOLS): string => draw(TOOLS[tool], `fill="none" stroke="${NEUTRAL}" stroke-width="1.4"`)
