import 'server-only'
import type { z } from 'zod'
import { AccessError, UserError } from './errors'

export type ActionResult<T> = { success: true; data: T } | { success: false; error: string }

// Next.js masque en production le message des erreurs levées par une server
// action. Le résultat est donc transporté dans une enveloppe, et seuls les
// messages prévus pour l'utilisateur en sortent.
export function describeError(error: unknown): string {
  if (error instanceof UserError || error instanceof AccessError) return error.message
  const code = (error as { code?: string } | null)?.code
  if (code === 'P2002') return 'Un élément avec cette référence ou ce nom existe déjà.'
  if (code === 'P2025') return 'Cet élément n’existe plus. Recharge la page.'
  if (code === 'P2003') return 'Cet élément est encore utilisé ailleurs.'
  if (code === 'P2020') return 'Un montant est trop grand pour être enregistré.'
  console.error('Erreur serveur non prévue :', error)
  return 'Une erreur est survenue. Réessaie dans un instant.'
}

function describeInput(error: z.ZodError): string {
  const issue = error.issues[0]
  // Message écrit dans le schéma (les messages par défaut de zod sont en anglais).
  if (issue && !/^(Invalid|Too |Unrecognized|Expected)/.test(issue.message)) return issue.message
  if (issue?.code === 'too_big') return 'Une valeur saisie est trop grande.'
  if (issue?.code === 'invalid_format' && issue.format === 'email') return 'L’adresse e-mail n’est pas valide.'
  if (issue?.code === 'invalid_format' && issue.format === 'url') return 'L’adresse web n’est pas valide.'
  return 'Un champ est manquant ou invalide. Vérifie le formulaire.'
}

export function action<S extends z.ZodType, R>(schema: S, handler: (data: z.output<S>) => Promise<R>) {
  return async (input: z.input<S>): Promise<ActionResult<R>> => {
    const parsed = schema.safeParse(input)
    if (!parsed.success) return { success: false, error: describeInput(parsed.error) }
    try {
      return { success: true, data: await handler(parsed.data) }
    } catch (error) {
      return { success: false, error: describeError(error) }
    }
  }
}

export function simpleAction<R>(handler: () => Promise<R>) {
  return async (): Promise<ActionResult<R>> => {
    try {
      return { success: true, data: await handler() }
    } catch (error) {
      return { success: false, error: describeError(error) }
    }
  }
}
