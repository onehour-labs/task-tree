export type Origin = 'local' | 'cloud'

export type RunStatus = 'done' | 'running' | 'blocked' | 'failed' | 'unknown'

/** Ce qu'une exécution attend de la personne : une réponse, une autorisation, ou un regard sur son échec. */
export type Ask = { kind: 'question' | 'permission' | 'failure'; text: string | null }

/** Une exécution d'une tâche. */
export type Run = {
  sessionId: string
  startedAt: number
  status: RunStatus
  /** Court bilan ; `null` s'il n'est pas connu. */
  summary: string | null
  /** Fini sans message : rien à dire (`silent`), ou arrêté par l'erreur donnée dans `summary` (`error`). */
  note?: 'silent' | 'error'
  ask?: Ask
}

/** Bilans lus dans le cloud pour une tâche, à l'ouverture de sa fiche. */
export type Report = { runs: Run[]; isLoading: boolean; error: string | null }

export type Task = {
  /** `local:<id>` ou `cloud:<id>` : la clé utilisée pour le rangement. */
  key: string
  origin: Origin
  title: string
  cron: string | null
  /** Décalage horaire du cron, en minutes. */
  offsetMinutes: number
  isEnabled: boolean
  isReminder: boolean
  createdAt: number | null
  /** Dernier changement d'horaire ou remise en marche, sur le Mac : rien n'était attendu avant. */
  rescheduledAt: number | null
  lastRunAt: number | null
  nextRunAt: number | null
  /** Dernières exécutions connues, la plus récente d'abord ; sans bilan pour le cloud. */
  runs: Run[]
  /** Toutes les exécutions se suivent dans une même session (cloud). */
  isPersistent: boolean
  isRunning: boolean
  summary: string
  /** Indices de rangement par défaut : dossier de travail ou projet cloud. */
  source: string
}

export type Folder = { id: string; label: string; parent: string | null; color?: string }

export type Layout = {
  folders: Folder[]
  assignments: Record<string, string>
  /** Dossier par défaut d'un projet cloud ou d'un dossier de travail. */
  sources: Record<string, string>
  /** Nom affiché au centre ; absent, celui de la langue. */
  hub?: string
  /** Passages manqués jugés normaux : heure prévue du dernier, par tâche. */
  excused?: Record<string, number>
  /** Tâches cachées de l'arbre, par clé. */
  hidden?: string[]
  /** Langue choisie ; absente, celle de l'app. */
  language?: string
}

export type Failure = { source: 'local' | 'cloud' | 'other'; reason: string }

export type Snapshot = {
  tasks: Task[]
  layout: Layout
  readAt: number | null
  isLoading: boolean
  /** Codes d'erreur, traduits à l'affichage. */
  errors: Failure[]
  /** Langue et fuseau de l'ordinateur. */
  locale: string | null
  zone: string | null
  offsetMinutes: number
}

export type View = {
  focus: string | null
  selected: string | null
  /** Première ligne visible du panneau à l'ouverture de la fiche : la modale s'y pose. */
  top: number
  showDone: boolean
  showPaused: boolean
  showHidden: boolean
  showSettings: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'task-tree': { snapshot: Shaped<Snapshot>; view: Shaped<View>; reports: Shaped<Record<string, Report>>; minute: Shaped<number> }
  }
}
