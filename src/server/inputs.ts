import { z } from 'zod'
import { UserError } from './errors'

// Les montants sont stockés en Int4 : au-delà, PostgreSQL refuserait l'écriture.
export const maxAmount = 2_000_000_000
const amountMessage = 'Le montant doit être compris entre 0 et 2 000 000 000.'

export const amount = z.number({ error: 'Saisis un montant valide.' }).min(0, { error: amountMessage }).max(maxAmount, { error: amountMessage })
export const positiveAmount = amount.refine((value) => Math.round(value) > 0, { error: 'Le montant doit être supérieur à zéro.' })
export const quantity = z.number().int().min(1).max(1_000_000)
export const id = z.string().min(1).max(64)
export const rate = z.number().min(0).max(100).transform((value) => Math.round(value * 100) / 100)
export const shortText = z.string().trim().max(200)
export const requiredText = shortText.min(1)
export const longText = z.string().trim().max(2000)
export const optionalEmail = z.union([z.literal(''), z.string().trim().email()]).optional()

export const optionalUrl = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().url().max(2000).refine((value) => /^https?:\/\//i.test(value), { error: 'L’adresse doit commencer par http:// ou https://.' }).optional(),
)

export const optionalHexColor = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
)

export const paymentMethods = ['Cash', 'MobileMoney', 'Card', 'BankTransfer', 'Cheque'] as const

export const documentLine = z.object({
  itemId: z.string().optional(),
  description: z.string().trim().min(1).max(500),
  quantity,
  unitPrice: amount,
})

export function parseDate(value: string): Date {
  const date = new Date(value)
  const year = date.getFullYear()
  if (Number.isNaN(year) || year < 1970 || year > 2100) throw new UserError('Une date saisie est invalide.')
  return date
}
