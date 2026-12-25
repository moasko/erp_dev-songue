// Erreur dont le message est destiné à l'utilisateur. Toute autre erreur est
// journalisée côté serveur et remplacée par un message générique.
export class UserError extends Error {
  name = 'UserError'
}

export type AccessErrorCode = 'unauthenticated' | 'denied' | 'module_disabled'

const accessMessages: Record<AccessErrorCode, string> = {
  unauthenticated: 'Ta session a expiré. Reconnecte-toi.',
  denied: 'Tu n’as pas la permission de faire cette action.',
  module_disabled: 'Ce module est désactivé.',
}

export class AccessError extends Error {
  name = 'AccessError'
  constructor(readonly code: AccessErrorCode) {
    super(accessMessages[code])
  }
}
