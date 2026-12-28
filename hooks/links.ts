import type { Run, Task } from '../types'

const SAFE = /^[\w.-]+$/
const checked = (id: string) => {
  if (!SAFE.test(id)) throw new Error('unexpected-id')
  return id
}

/** Page de la tâche dans l'app Claude. */
export const taskLink = (task: Task) => `claude://claude.ai/epitaxy/scheduled/${checked(task.key.slice(task.key.indexOf(':') + 1))}`

/** Session d'une exécution dans l'app Claude. */
export const runLink = (run: Run) => {
  const id = checked(run.sessionId)
  return id.startsWith('local_') ? `claude://claude.ai/epitaxy/${id}` : `claude://claude.ai/code/${id.replace(/^cse_/, 'session_')}`
}
