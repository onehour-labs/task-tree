import type { Folder, Layout } from '../types'

const MAX_HUB = 40
export const EMPTY_LAYOUT: Layout = { folders: [], assignments: {}, sources: {} }

/** Une modification du rangement. Elle échoue avec un code, traduit à l'affichage. */
export type Edit = (layout: Layout) => Layout

const slug = (label: string) =>
  label.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'folder'

const need = (layout: Layout, id: string) => {
  if (!layout.folders.some(folder => folder.id === id)) throw new Error('unknown-folder')
}

export const assign = (key: string, folder: string): Edit => layout => {
  need(layout, folder)
  return { ...layout, assignments: { ...layout.assignments, [key]: folder } }
}

export const addFolder = (name: string, parent: string | null): Edit => layout => {
  if (parent !== null) need(layout, parent)
  const label = name.trim()
  if (layout.folders.some(folder => folder.parent === parent && folder.label.toLowerCase() === label.toLowerCase())) {
    throw new Error(`folder-exists: ${label}`)
  }
  const base = slug(label)
  let id = base
  for (let index = 2; layout.folders.some(folder => folder.id === id); index += 1) id = `${base}-${index}`
  return { ...layout, folders: [...layout.folders, { id, label, parent }] }
}

export const removeFolder = (id: string): Edit => layout => {
  need(layout, id)
  // Un dossier encore cité ne part pas : ses tâches perdraient leur place.
  const used = [...layout.folders.map(folder => folder.parent), ...Object.values(layout.assignments), ...Object.values(layout.sources)]
  if (used.includes(id)) throw new Error('folder-in-use')
  return { ...layout, folders: layout.folders.filter(folder => folder.id !== id) }
}

/** `null` rend au dossier sa couleur automatique. */
export const paint = (id: string, color: string | null): Edit => layout => {
  need(layout, id)
  const painted = ({ color: _, ...folder }: Folder): Folder => (color === null ? folder : { ...folder, color })
  return { ...layout, folders: layout.folders.map(folder => (folder.id === id ? painted(folder) : folder)) }
}

/** Un nom vide revient à celui de la langue. */
export const rename = (name: string): Edit => ({ hub: _, ...layout }) => {
  const hub = name.trim().replace(/\s+/g, ' ').slice(0, MAX_HUB)
  return hub === '' ? layout : { ...layout, hub }
}

/** `auto` revient à la langue de l'app. */
export const speak = (code: string): Edit => ({ language: _, ...layout }) => (code === 'auto' ? layout : { ...layout, language: code })

/** Cache une tâche de l'arbre, ou l'y remet. Elle continue de tourner. */
export const conceal = (key: string, isHidden: boolean): Edit => ({ hidden = [], ...layout }) => {
  const others = hidden.filter(one => one !== key)
  return isHidden ? { ...layout, hidden: [...others, key] } : others.length === 0 ? layout : { ...layout, hidden: others }
}

/** Retient qu'un passage manqué est normal ; `null` remet l'alerte. */
export const excuse = (key: string, missed: number | null): Edit => ({ excused = {}, ...layout }) => {
  const { [key]: _, ...others } = excused
  const kept = missed === null ? others : { ...others, [key]: missed }
  return Object.keys(kept).length === 0 ? layout : { ...layout, excused: kept }
}
