import type { ActionResult } from '~/server/action'

// Déballe le résultat d'une server action : renvoie les données ou lève une
// erreur dont le message est affichable.
export async function unwrap<T>(result: Promise<ActionResult<T>>): Promise<T> {
  let value: ActionResult<T>
  try {
    value = await result
  } catch {
    throw new Error('Connexion au serveur impossible. Vérifie le réseau puis réessaie.')
  }
  if (!value.success) throw new Error(value.error)
  return value.data
}
