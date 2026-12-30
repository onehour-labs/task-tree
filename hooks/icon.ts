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

/** Nuage ou ordinateur ; plein si la tâche revient, vide si elle ne part qu'une fois. */
export const taskIcon = (origin: Origin | 'any', status: Status, color: string = NEUTRAL): string => {
  const tint = TINT[status] ?? color
  const fill = status === 'planned' || status === 'done' ? 'none' : tint
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" fill="${fill}" stroke="${tint}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${SHAPE[origin]}</svg>`
}
