import type { Ask, RunStatus } from '../types'
import type { Status } from './model'

const two = (value: number) => String(value).padStart(2, '0')
const clock = (hour: number, minute: number) => `${hour}:${two(minute)}`
const list = (word: string) => (items: readonly (string | number)[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`

/** Tous les textes du panneau. Une langue incomplète ne passe pas le typage. */
export type Messages = {
  /** Nom de la langue, dans cette langue. */
  name: string
  title: string
  hub: string
  command: string
  opened: string
  untitled: string
  unsorted: string
  tasks: (count: number) => string
  status: Record<Status, string>
  run: Record<RunStatus, string>
  /** Tâches qui attendent la personne. */
  attention: { title: (count: number) => string; ask: Record<Ask['kind'], string> }
  legend: { cloud: string; local: string; active: string; planned: string; waiting: string; running: string; late: string; paused: string; done: string; progress: string; color: string }
  /** L'heure, la date, puis les deux ensemble. */
  time: (hour: number, minute: number) => string
  date: (year: number, month: number, day: number) => string
  moment: (date: string, time: string) => string
  minutes: (count: number) => string
  hours: (count: number) => string
  days: (count: number) => string
  /** Les mêmes, en toutes lettres, et de quoi les énumérer. */
  full: { minutes: (count: number) => string; hours: (count: number) => string; days: (count: number) => string }
  and: (items: string[]) => string
  justNow: string
  soon: string
  ago: (amount: string) => string
  ahead: (amount: string) => string
  cron: {
    atTimes: (times: string[]) => string
    hourly: string
    perHour: (count: number) => string
    perDay: (count: number) => string
    daily: string
    workdays: string
    /** Du dimanche au samedi. */
    weekdays: readonly string[]
    monthDays: (days: number[]) => string
    once: string
  }
  neverStarted: string
  summary: { running: (count: number) => string; late: (count: number) => string; readAt: (when: string) => string }
  actions: {
    showAll: string; showPaused: (count: number) => string; hidePaused: string; showDone: string; hideDone: string
    expand: string; refresh: string; loading: string; settings: string; hideSettings: string; removeFolder: string
    close: string; openTask: string; openRun: string; openSession: string; configure: string; excuse: string; accuse: string; conceal: string; restore: string; showHidden: (count: number) => string; hideHidden: string; closeDetails: string
  }
  details: {
    missed: (date: string) => string; excused: (date: string) => string
    cloud: string; local: string; repeats: string; lastStart: string; next: string; none: string; noNext: string
    runs: string; runsLoading: string; noRuns: string; prompt: string; moveTo: string; cloudHistory: string
    readingReport: string; runInProgress: string; noReport: string; silent: string; blocked: (detail: string) => string
  }
  folder: {
    create: string; createIn: (parent: string) => string; name: string; submit: string; created: (label: string) => string
    empty: string; describe: (label: string, count: number) => string
    color: string; currentColor: (color: string) => string; autoColor: string; parentColor: string
  }
  colors: Record<ColorName, string>
  settings: { hub: string; hubSubmit: string; language: string; auto: string }
  loadingTasks: string
  noTasks: string
  failures: {
    local: (detail: string) => string; cloud: (detail: string) => string; report: (detail: string) => string
    save: (detail: string) => string; open: (detail: string) => string
  }
  /** Raisons d'échec, par code : `code` ou `code: détail`. */
  reasons: Record<Reason, (detail: string) => string>
}

export type ColorName =
  | 'blue' | 'indigo' | 'violet' | 'plum' | 'pink' | 'red' | 'orange' | 'ochre' | 'olive' | 'green' | 'emerald' | 'turquoise' | 'brown' | 'gray'

export type Reason =
  | 'call-refused' | 'bad-status' | 'too-many-pages' | 'unexpected-id' | 'not-a-list' | 'exit-code'
  | 'app-not-found' | 'layout-busy' | 'sessions-unreadable' | 'folder-exists' | 'folder-in-use' | 'unknown-folder'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

const en: Messages = {
  name: 'English',
  title: 'My tasks',
  hub: 'My Agents',
  command: 'Open the tree of scheduled tasks',
  opened: 'Task tree opened.',
  untitled: 'Untitled',
  unsorted: 'Unsorted',
  tasks: count => plural(count, 'task', 'tasks'),
  status: { waiting: 'needs attention', running: 'running', late: 'missed run', active: 'active', planned: 'planned once', paused: 'paused', done: 'finished' },
  run: { done: 'finished', running: 'running', blocked: 'blocked', failed: 'failed', unknown: 'unknown outcome' },
  attention: { title: count => `Needs your attention (${count})`, ask: { question: 'waiting for your answer', permission: 'waiting for your approval', failure: 'run failed' } },
  legend: { cloud: 'Cloud', local: 'This Mac', active: 'Recurring', planned: 'One time', waiting: 'Needs attention', running: 'Running', late: 'Missed run', paused: 'Paused', done: 'Finished', progress: 'Time elapsed between the last run and the next', color: 'Color: its folder’s' },
  time: (hour, minute) => `${hour % 12 || 12}:${two(minute)} ${hour < 12 ? 'AM' : 'PM'}`,
  date: (year, month, day) => `${MONTHS[month - 1]} ${day}, ${year}`,
  moment: (date, time) => `${date} at ${time}`,
  minutes: count => `${count} min`,
  hours: count => `${count} h`,
  days: count => `${count} d`,
  full: { minutes: count => plural(count, 'minute', 'minutes'), hours: count => plural(count, 'hour', 'hours'), days: count => plural(count, 'day', 'days') },
  and: list('and'),
  justNow: 'just now',
  soon: 'any moment now',
  ago: amount => `${amount} ago`,
  ahead: amount => `in ${amount}`,
  cron: {
    atTimes: times => `at ${list('and')(times)}`,
    hourly: 'every hour',
    perHour: count => `${count} times an hour`,
    perDay: count => `${count} times a day`,
    daily: 'every day',
    workdays: 'on weekdays',
    weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    monthDays: days => `on day ${list('and')(days)} of the month`,
    once: 'one time',
  },
  neverStarted: 'never started',
  summary: { running: count => `${count} running`, late: count => `${count} to check`, readAt: when => `read ${when}` },
  actions: {
    showAll: 'Show all', showPaused: count => `Also show paused tasks (${count})`, hidePaused: 'Hide paused tasks',
    showDone: 'Show finished', hideDone: 'Hide finished', expand: 'Expand', refresh: 'Refresh', loading: 'Reading…',
    settings: 'Settings', hideSettings: 'Hide settings', removeFolder: 'Delete this empty folder',
    close: 'Close', openTask: 'Open the task', openRun: 'View', openSession: 'Open the session', configure: 'Configure the task', excuse: 'It is expected, clear the alert', accuse: 'Restore the alert', conceal: 'Hide from the tree', restore: 'Put back in the tree',
    showHidden: count => `Also show hidden tasks (${count})`, hideHidden: 'Stop showing hidden tasks', closeDetails: 'Close the details',
  },
  details: {
    missed: date => `The run due on ${date} did not start.`, excused: date => `Missed run of ${date}, marked as expected.`,
    cloud: 'in the cloud', local: 'on this Mac', repeats: 'Repeats', lastStart: 'Last start', next: 'Next', none: 'none', noNext: 'none',
    runs: 'Latest runs', runsLoading: 'Latest runs (reading…)', noRuns: 'No known run.', prompt: 'Instructions', moveTo: 'Move to',
    cloudHistory: 'The cloud only gives the latest run. The next ones will be added here as the panel reads them.',
    readingReport: 'Reading the report…', runInProgress: 'Run in progress.', noReport: 'Report not available.', silent: 'Nothing to report.',
    blocked: detail => `No message posted. Last error: ${detail}`,
  },
  folder: {
    create: 'New folder', createIn: parent => `Subfolder of ${parent}`, name: 'Name', submit: 'create',
    created: label => `Folder “${label}” created. To move a task into it, open the task’s details.`,
    empty: 'Empty folder. To move a task here, open its details and choose “Move to”.',
    describe: (label, count) => `Folder ${label}, ${plural(count, 'task', 'tasks')}`,
    color: 'Color', currentColor: color => `${color}, current color`, autoColor: 'Automatic', parentColor: 'Same as the parent folder',
  },
  colors: {
    blue: 'blue', indigo: 'indigo', violet: 'violet', plum: 'plum', pink: 'pink', red: 'red', orange: 'orange', ochre: 'ochre',
    olive: 'olive', green: 'green', emerald: 'emerald', turquoise: 'turquoise', brown: 'brown', gray: 'gray',
  },
  settings: { hub: 'Name in the center', hubSubmit: 'save', language: 'Language', auto: 'Automatic' },
  loadingTasks: 'Reading the tasks…',
  noTasks: 'No task to show.',
  failures: {
    local: detail => `Local tasks could not be read: ${detail}`,
    cloud: detail => `Cloud tasks could not be read: ${detail}`,
    report: detail => `The cloud report could not be read: ${detail}`,
    save: detail => `Not saved: ${detail}`,
    open: detail => `Could not open: ${detail}`,
  },
  reasons: {
    'call-refused': () => 'call refused',
    'bad-status': detail => `response ${detail}`,
    'too-many-pages': () => 'the list is too long',
    'unexpected-id': () => 'unexpected identifier',
    'not-a-list': () => 'response without a list',
    'exit-code': detail => `code ${detail}`,
    'app-not-found': () => 'Claude app data not found on this computer',
    'layout-busy': () => 'another session is changing the folders, try again',
    'sessions-unreadable': detail => `Unreadable sessions: ${detail}`,
    'folder-exists': detail => `the folder “${detail}” already exists here`,
    'folder-in-use': () => 'this folder is still in use',
    'unknown-folder': () => 'unknown folder',
  },
}

const fr: Messages = {
  name: 'Français',
  title: 'Mes tâches',
  hub: 'Mes Agents',
  command: "Ouvrir l'arbre des tâches planifiées",
  opened: 'Arbre des tâches ouvert.',
  untitled: 'Sans titre',
  unsorted: 'À ranger',
  tasks: count => `${count} ${count < 2 ? 'tâche' : 'tâches'}`,
  status: { waiting: 'à traiter', running: 'en cours', late: 'passage manqué', active: 'active', planned: 'prévue une fois', paused: 'en pause', done: 'terminée' },
  run: { done: 'terminée', running: 'en cours', blocked: 'bloquée', failed: 'en échec', unknown: 'issue inconnue' },
  attention: { title: count => `À traiter (${count})`, ask: { question: 'attend une réponse', permission: 'attend une autorisation', failure: 'exécution en échec' } },
  legend: { cloud: 'Cloud', local: 'Mac', active: 'Récurrente', planned: 'Une seule fois', waiting: 'À traiter', running: 'En cours', late: 'Passage manqué', paused: 'En pause', done: 'Terminée', progress: 'Temps écoulé entre le dernier passage et le prochain', color: 'Couleur : celle du dossier' },
  time: (hour, minute) => `${hour} h ${two(minute)}`,
  date: (year, month, day) => `${two(day)}/${two(month)}/${year}`,
  moment: (date, time) => `${date} à ${time}`,
  minutes: count => `${count} min`,
  hours: count => `${count} h`,
  days: count => `${count} j`,
  full: { minutes: count => `${count} minute${count < 2 ? '' : 's'}`, hours: count => `${count} heure${count < 2 ? '' : 's'}`, days: count => `${count} jour${count < 2 ? '' : 's'}` },
  and: list('et'),
  justNow: "à l'instant",
  soon: "d'un instant à l'autre",
  ago: amount => `il y a ${amount}`,
  ahead: amount => `dans ${amount}`,
  cron: {
    atTimes: times => `à ${list('et')(times)}`,
    hourly: 'toutes les heures',
    perHour: count => `${count} fois par heure`,
    perDay: count => `${count} fois par jour`,
    daily: 'chaque jour',
    workdays: 'en semaine',
    weekdays: ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'],
    monthDays: days => `le ${days.join(' et le ')} du mois`,
    once: 'une seule fois',
  },
  neverStarted: 'jamais parti',
  summary: { running: count => `${count} en cours`, late: count => `${count} à vérifier`, readAt: when => `lu ${when}` },
  actions: {
    showAll: 'Tout voir', showPaused: count => `Afficher aussi les tâches en pause (${count})`, hidePaused: 'Masquer les tâches en pause',
    showDone: 'Voir les terminées', hideDone: 'Masquer les terminées', expand: 'Agrandir', refresh: 'Actualiser', loading: 'Lecture…',
    settings: 'Réglages', hideSettings: 'Masquer les réglages', removeFolder: 'Supprimer ce dossier vide',
    close: 'Fermer', openTask: 'Ouvrir la tâche', openRun: 'Voir', openSession: 'Ouvrir la session', configure: 'Configurer la tâche', excuse: "C'est normal, retirer l'alerte", accuse: "Remettre l'alerte", conceal: "Cacher de l'arbre", restore: "Remettre dans l'arbre",
    showHidden: count => `Afficher aussi les tâches cachées (${count})`, hideHidden: 'Masquer les tâches cachées', closeDetails: 'Fermer la fiche',
  },
  details: {
    missed: date => `Le passage prévu le ${date} n'a pas démarré.`, excused: date => `Passage manqué du ${date}, jugé normal.`,
    cloud: 'dans le cloud', local: 'sur le Mac', repeats: 'Répétition', lastStart: 'Dernier départ', next: 'Prochain', none: 'aucun', noNext: 'aucun',
    runs: 'Dernières exécutions', runsLoading: 'Dernières exécutions (lecture…)', noRuns: 'Aucune exécution connue.', prompt: 'Consigne', moveTo: 'Ranger dans',
    cloudHistory: "Le cloud ne donne que la dernière exécution. Les suivantes s'ajouteront ici au fil des lectures du panneau.",
    readingReport: 'Lecture du bilan…', runInProgress: 'Exécution en cours.', noReport: 'Bilan indisponible.', silent: 'Rien signalé.',
    blocked: detail => `Aucun message publié. Dernière erreur : ${detail}`,
  },
  folder: {
    create: 'Nouveau dossier', createIn: parent => `Sous-dossier de ${parent}`, name: 'Nom', submit: 'créer',
    created: label => `Dossier « ${label} » créé. Pour y ranger une tâche, ouvre sa fiche.`,
    empty: 'Dossier vide. Pour y ranger une tâche, ouvre sa fiche et choisis « Ranger dans ».',
    describe: (label, count) => `Dossier ${label}, ${count} ${count < 2 ? 'tâche' : 'tâches'}`,
    color: 'Couleur', currentColor: color => `${color}, couleur actuelle`, autoColor: 'Automatique', parentColor: 'Comme le dossier parent',
  },
  colors: {
    blue: 'bleu', indigo: 'indigo', violet: 'violet', plum: 'prune', pink: 'rose', red: 'rouge', orange: 'orange', ochre: 'ocre',
    olive: 'olive', green: 'vert', emerald: 'émeraude', turquoise: 'turquoise', brown: 'brun', gray: 'gris',
  },
  settings: { hub: 'Nom au centre', hubSubmit: 'enregistrer', language: 'Langue', auto: 'Automatique' },
  loadingTasks: 'Lecture des tâches…',
  noTasks: 'Aucune tâche à afficher.',
  failures: {
    local: detail => `Tâches locales illisibles : ${detail}`,
    cloud: detail => `Tâches cloud illisibles : ${detail}`,
    report: detail => `Bilan cloud illisible : ${detail}`,
    save: detail => `Non enregistré : ${detail}`,
    open: detail => `Ouverture impossible : ${detail}`,
  },
  reasons: {
    'call-refused': () => 'appel refusé',
    'bad-status': detail => `réponse ${detail}`,
    'too-many-pages': () => 'liste trop longue',
    'unexpected-id': () => 'identifiant inattendu',
    'not-a-list': () => 'réponse sans liste',
    'exit-code': detail => `code ${detail}`,
    'app-not-found': () => "données de l'app Claude introuvables sur cet ordinateur",
    'layout-busy': () => 'une autre session modifie les dossiers, réessayer',
    'sessions-unreadable': detail => `Sessions illisibles : ${detail}`,
    'folder-exists': detail => `le dossier « ${detail} » existe déjà ici`,
    'folder-in-use': () => 'ce dossier sert encore',
    'unknown-folder': () => 'dossier inconnu',
  },
}

const es: Messages = {
  name: 'Español',
  title: 'Mis tareas',
  hub: 'Mis Agentes',
  command: 'Abrir el árbol de tareas programadas',
  opened: 'Árbol de tareas abierto.',
  untitled: 'Sin título',
  unsorted: 'Sin clasificar',
  tasks: count => plural(count, 'tarea', 'tareas'),
  status: { waiting: 'requiere atención', running: 'en curso', late: 'ejecución omitida', active: 'activa', planned: 'prevista una vez', paused: 'en pausa', done: 'terminada' },
  run: { done: 'terminada', running: 'en curso', blocked: 'bloqueada', failed: 'con error', unknown: 'resultado desconocido' },
  attention: { title: count => `Requiere tu atención (${count})`, ask: { question: 'espera una respuesta', permission: 'espera una autorización', failure: 'ejecución con error' } },
  legend: { cloud: 'Nube', local: 'Mac', active: 'Recurrente', planned: 'Una sola vez', waiting: 'Requiere atención', running: 'En curso', late: 'Ejecución omitida', paused: 'En pausa', done: 'Terminada', progress: 'Tiempo transcurrido entre la última ejecución y la próxima', color: 'Color: el de la carpeta' },
  time: clock,
  date: (year, month, day) => `${two(day)}/${two(month)}/${year}`,
  moment: (date, time) => `${date}, ${time}`,
  minutes: count => `${count} min`,
  hours: count => `${count} h`,
  days: count => `${count} d`,
  full: { minutes: count => plural(count, 'minuto', 'minutos'), hours: count => plural(count, 'hora', 'horas'), days: count => plural(count, 'día', 'días') },
  and: list('y'),
  justNow: 'ahora mismo',
  soon: 'en cualquier momento',
  ago: amount => `hace ${amount}`,
  ahead: amount => `en ${amount}`,
  cron: {
    atTimes: times => `a las ${list('y')(times)}`,
    hourly: 'cada hora',
    perHour: count => `${count} veces por hora`,
    perDay: count => `${count} veces al día`,
    daily: 'cada día',
    workdays: 'de lunes a viernes',
    weekdays: ['dom.', 'lun.', 'mar.', 'mié.', 'jue.', 'vie.', 'sáb.'],
    monthDays: days => `el día ${list('y')(days)} del mes`,
    once: 'una sola vez',
  },
  neverStarted: 'nunca iniciada',
  summary: { running: count => `${count} en curso`, late: count => `${count} por revisar`, readAt: when => `leído ${when}` },
  actions: {
    showAll: 'Ver todo', showPaused: count => `Mostrar también las tareas en pausa (${count})`, hidePaused: 'Ocultar las tareas en pausa',
    showDone: 'Ver las terminadas', hideDone: 'Ocultar las terminadas', expand: 'Ampliar', refresh: 'Actualizar', loading: 'Leyendo…',
    settings: 'Ajustes', hideSettings: 'Ocultar los ajustes', removeFolder: 'Eliminar esta carpeta vacía',
    close: 'Cerrar', openTask: 'Abrir la tarea', openRun: 'Ver', openSession: 'Abrir la sesión', configure: 'Configurar la tarea', excuse: 'Es normal, quitar la alerta', accuse: 'Restablecer la alerta', conceal: 'Ocultar del árbol', restore: 'Volver a mostrar en el árbol',
    showHidden: count => `Mostrar también las tareas ocultas (${count})`, hideHidden: 'Dejar de mostrar las tareas ocultas', closeDetails: 'Cerrar la ficha',
  },
  details: {
    missed: date => `La ejecución prevista el ${date} no se inició.`, excused: date => `Ejecución omitida del ${date}, considerada normal.`,
    cloud: 'en la nube', local: 'en este Mac', repeats: 'Repetición', lastStart: 'Último inicio', next: 'Próxima', none: 'ninguno', noNext: 'ninguna',
    runs: 'Últimas ejecuciones', runsLoading: 'Últimas ejecuciones (leyendo…)', noRuns: 'Ninguna ejecución conocida.', prompt: 'Instrucciones', moveTo: 'Mover a',
    cloudHistory: 'La nube solo da la última ejecución. Las siguientes se añadirán aquí a medida que el panel las lea.',
    readingReport: 'Leyendo el informe…', runInProgress: 'Ejecución en curso.', noReport: 'Informe no disponible.', silent: 'Nada que señalar.',
    blocked: detail => `Ningún mensaje publicado. Último error: ${detail}`,
  },
  folder: {
    create: 'Nueva carpeta', createIn: parent => `Subcarpeta de ${parent}`, name: 'Nombre', submit: 'crear',
    created: label => `Carpeta «${label}» creada. Para mover una tarea a ella, abre su ficha.`,
    empty: 'Carpeta vacía. Para mover una tarea aquí, abre su ficha y elige «Mover a».',
    describe: (label, count) => `Carpeta ${label}, ${plural(count, 'tarea', 'tareas')}`,
    color: 'Color', currentColor: color => `${color}, color actual`, autoColor: 'Automático', parentColor: 'Como la carpeta superior',
  },
  colors: {
    blue: 'azul', indigo: 'índigo', violet: 'violeta', plum: 'ciruela', pink: 'rosa', red: 'rojo', orange: 'naranja', ochre: 'ocre',
    olive: 'oliva', green: 'verde', emerald: 'esmeralda', turquoise: 'turquesa', brown: 'marrón', gray: 'gris',
  },
  settings: { hub: 'Nombre en el centro', hubSubmit: 'guardar', language: 'Idioma', auto: 'Automático' },
  loadingTasks: 'Leyendo las tareas…',
  noTasks: 'Ninguna tarea que mostrar.',
  failures: {
    local: detail => `No se pudieron leer las tareas locales: ${detail}`,
    cloud: detail => `No se pudieron leer las tareas de la nube: ${detail}`,
    report: detail => `No se pudo leer el informe de la nube: ${detail}`,
    save: detail => `No se ha guardado: ${detail}`,
    open: detail => `No se pudo abrir: ${detail}`,
  },
  reasons: {
    'call-refused': () => 'llamada rechazada',
    'bad-status': detail => `respuesta ${detail}`,
    'too-many-pages': () => 'lista demasiado larga',
    'unexpected-id': () => 'identificador inesperado',
    'not-a-list': () => 'respuesta sin lista',
    'exit-code': detail => `código ${detail}`,
    'app-not-found': () => 'datos de la app Claude no encontrados en este ordenador',
    'layout-busy': () => 'otra sesión está modificando las carpetas, inténtalo de nuevo',
    'sessions-unreadable': detail => `Sesiones ilegibles: ${detail}`,
    'folder-exists': detail => `la carpeta «${detail}» ya existe aquí`,
    'folder-in-use': () => 'esta carpeta aún se usa',
    'unknown-folder': () => 'carpeta desconocida',
  },
}

const de: Messages = {
  name: 'Deutsch',
  title: 'Meine Aufgaben',
  hub: 'Meine Agenten',
  command: 'Baum der geplanten Aufgaben öffnen',
  opened: 'Aufgabenbaum geöffnet.',
  untitled: 'Ohne Titel',
  unsorted: 'Nicht einsortiert',
  tasks: count => plural(count, 'Aufgabe', 'Aufgaben'),
  status: { waiting: 'braucht Aufmerksamkeit', running: 'läuft', late: 'Lauf verpasst', active: 'aktiv', planned: 'einmalig geplant', paused: 'pausiert', done: 'beendet' },
  run: { done: 'beendet', running: 'läuft', blocked: 'blockiert', failed: 'fehlgeschlagen', unknown: 'Ergebnis unbekannt' },
  attention: { title: count => `Braucht deine Aufmerksamkeit (${count})`, ask: { question: 'wartet auf eine Antwort', permission: 'wartet auf eine Freigabe', failure: 'Lauf fehlgeschlagen' } },
  legend: { cloud: 'Cloud', local: 'Mac', active: 'Wiederkehrend', planned: 'Einmalig', waiting: 'Braucht Aufmerksamkeit', running: 'Läuft', late: 'Lauf verpasst', paused: 'Pausiert', done: 'Beendet', progress: 'Verstrichene Zeit zwischen letztem und nächstem Lauf', color: 'Farbe: die des Ordners' },
  time: clock,
  date: (year, month, day) => `${two(day)}.${two(month)}.${year}`,
  moment: (date, time) => `${date}, ${time}`,
  minutes: count => `${count} Min.`,
  hours: count => `${count} Std.`,
  days: count => plural(count, 'Tag', 'Tagen'),
  full: { minutes: count => plural(count, 'Minute', 'Minuten'), hours: count => plural(count, 'Stunde', 'Stunden'), days: count => plural(count, 'Tag', 'Tagen') },
  and: list('und'),
  justNow: 'gerade eben',
  soon: 'jeden Moment',
  ago: amount => `vor ${amount}`,
  ahead: amount => `in ${amount}`,
  cron: {
    atTimes: times => `um ${list('und')(times)}`,
    hourly: 'jede Stunde',
    perHour: count => `${count}-mal pro Stunde`,
    perDay: count => `${count}-mal am Tag`,
    daily: 'jeden Tag',
    workdays: 'Mo. bis Fr.',
    weekdays: ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'],
    monthDays: days => `am ${list('und')(days.map(day => `${day}.`))} des Monats`,
    once: 'einmalig',
  },
  neverStarted: 'nie gestartet',
  summary: { running: count => `${count} laufend`, late: count => `${count} zu prüfen`, readAt: when => `gelesen ${when}` },
  actions: {
    showAll: 'Alles anzeigen', showPaused: count => `Auch pausierte Aufgaben anzeigen (${count})`, hidePaused: 'Pausierte Aufgaben ausblenden',
    showDone: 'Beendete anzeigen', hideDone: 'Beendete ausblenden', expand: 'Vergrößern', refresh: 'Aktualisieren', loading: 'Wird gelesen…',
    settings: 'Einstellungen', hideSettings: 'Einstellungen ausblenden', removeFolder: 'Diesen leeren Ordner löschen',
    close: 'Schließen', openTask: 'Aufgabe öffnen', openRun: 'Ansehen', openSession: 'Sitzung öffnen', configure: 'Aufgabe konfigurieren', excuse: 'Das ist normal, Warnung entfernen', accuse: 'Warnung wiederherstellen', conceal: 'Im Baum ausblenden', restore: 'Wieder im Baum anzeigen',
    showHidden: count => `Auch ausgeblendete Aufgaben zeigen (${count})`, hideHidden: 'Ausgeblendete Aufgaben verbergen', closeDetails: 'Details schließen',
  },
  details: {
    missed: date => `Der am ${date} geplante Lauf ist nicht gestartet.`, excused: date => `Verpasster Lauf vom ${date}, als normal eingestuft.`,
    cloud: 'in der Cloud', local: 'auf diesem Mac', repeats: 'Wiederholung', lastStart: 'Letzter Start', next: 'Nächster', none: 'keiner', noNext: 'keiner',
    runs: 'Letzte Läufe', runsLoading: 'Letzte Läufe (wird gelesen…)', noRuns: 'Kein Lauf bekannt.', prompt: 'Anweisungen', moveTo: 'Verschieben nach',
    cloudHistory: 'Die Cloud liefert nur den letzten Lauf. Weitere kommen hier hinzu, sobald das Panel sie liest.',
    readingReport: 'Bericht wird gelesen…', runInProgress: 'Lauf im Gange.', noReport: 'Bericht nicht verfügbar.', silent: 'Nichts zu melden.',
    blocked: detail => `Keine Nachricht veröffentlicht. Letzter Fehler: ${detail}`,
  },
  folder: {
    create: 'Neuer Ordner', createIn: parent => `Unterordner von ${parent}`, name: 'Name', submit: 'anlegen',
    created: label => `Ordner „${label}“ angelegt. Um eine Aufgabe hineinzulegen, öffne ihre Details.`,
    empty: 'Leerer Ordner. Um eine Aufgabe hierher zu legen, öffne ihre Details und wähle „Verschieben nach“.',
    describe: (label, count) => `Ordner ${label}, ${plural(count, 'Aufgabe', 'Aufgaben')}`,
    color: 'Farbe', currentColor: color => `${color}, aktuelle Farbe`, autoColor: 'Automatisch', parentColor: 'Wie der übergeordnete Ordner',
  },
  colors: {
    blue: 'Blau', indigo: 'Indigo', violet: 'Violett', plum: 'Pflaume', pink: 'Pink', red: 'Rot', orange: 'Orange', ochre: 'Ocker',
    olive: 'Oliv', green: 'Grün', emerald: 'Smaragd', turquoise: 'Türkis', brown: 'Braun', gray: 'Grau',
  },
  settings: { hub: 'Name in der Mitte', hubSubmit: 'speichern', language: 'Sprache', auto: 'Automatisch' },
  loadingTasks: 'Aufgaben werden gelesen…',
  noTasks: 'Keine Aufgabe vorhanden.',
  failures: {
    local: detail => `Lokale Aufgaben nicht lesbar: ${detail}`,
    cloud: detail => `Cloud-Aufgaben nicht lesbar: ${detail}`,
    report: detail => `Cloud-Bericht nicht lesbar: ${detail}`,
    save: detail => `Nicht gespeichert: ${detail}`,
    open: detail => `Öffnen nicht möglich: ${detail}`,
  },
  reasons: {
    'call-refused': () => 'Aufruf abgelehnt',
    'bad-status': detail => `Antwort ${detail}`,
    'too-many-pages': () => 'Liste zu lang',
    'unexpected-id': () => 'unerwartete Kennung',
    'not-a-list': () => 'Antwort ohne Liste',
    'exit-code': detail => `Code ${detail}`,
    'app-not-found': () => 'Daten der Claude-App auf diesem Computer nicht gefunden',
    'layout-busy': () => 'eine andere Sitzung ändert gerade die Ordner, bitte erneut versuchen',
    'sessions-unreadable': detail => `Nicht lesbare Sitzungen: ${detail}`,
    'folder-exists': detail => `der Ordner „${detail}“ existiert hier bereits`,
    'folder-in-use': () => 'dieser Ordner wird noch verwendet',
    'unknown-folder': () => 'unbekannter Ordner',
  },
}

export const CATALOGS = { en, fr, es, de } as const
export type Language = keyof typeof CATALOGS
export const LANGUAGES = Object.keys(CATALOGS) as Language[]

const known = (tag: string | null | undefined): Language | undefined => {
  const code = (tag ?? '').toLowerCase().split(/[-_]/)[0]
  return LANGUAGES.find(language => language === code)
}

/** La langue choisie, sinon celle de l'app, sinon l'anglais. */
export const languageOf = (chosen: string | null | undefined, locale: string | null | undefined): Language => known(chosen) ?? known(locale) ?? 'en'

/** Dit une erreur codée ; un texte venu d'ailleurs passe tel quel. */
export const explain = (m: Messages, message: string): string => {
  const [, code = '', detail = ''] = /^([a-z-]+)(?:: ([\s\S]*))?$/.exec(message) ?? []
  return Object.hasOwn(m.reasons, code) ? m.reasons[code as Reason](detail) : message
}
