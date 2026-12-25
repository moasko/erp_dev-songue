import 'server-only'
import type { Prisma } from '@prisma/client'
import type { z } from 'zod'
import { computeDocumentTotals } from '~/utils/documents'
import { prisma } from './db'
import { UserError } from './errors'
import { maxAmount, type documentLine } from './inputs'

export type Tx = Prisma.TransactionClient

const documentPrefixes = { quote: 'DEV', sales_invoice: 'FAC', purchase_invoice: 'ACH', pos_ticket: 'POS' } as const

// Numérotation continue par type de document et par année (FAC-2026-00001...).
// L'upsert SQL est atomique ; à appeler dans la transaction qui crée le document
// pour qu'un échec ne laisse pas de trou.
export async function nextDocumentReference(tx: Tx, companyId: string, kind: keyof typeof documentPrefixes) {
  const year = new Date().getFullYear()
  const key = `${kind}:${year}`
  const rows = await tx.$queryRaw<Array<{ value: number }>>`
    INSERT INTO "DocumentSequence" ("companyId", "key", "nextNumber") VALUES (${companyId}, ${key}, 2)
    ON CONFLICT ("companyId", "key") DO UPDATE SET "nextNumber" = "DocumentSequence"."nextNumber" + 1
    RETURNING "nextNumber" - 1 AS value`
  return `${documentPrefixes[kind]}-${year}-${String(rows[0].value).padStart(5, '0')}`
}

export async function audit(
  tx: Tx,
  actor: { company: { id: string }; user: { id: string } },
  action: string,
  entity: string,
  entityId: string,
  metadata?: Record<string, unknown>,
) {
  await tx.auditLog.create({
    data: { companyId: actor.company.id, actorId: actor.user.id, action, entity, entityId, metadata: metadata ? JSON.stringify(metadata) : null },
  })
}

export async function findActiveAccount(companyId: string, accountId: string) {
  const account = await prisma.bankAccount.findFirst({ where: { id: accountId, companyId } })
  if (!account) throw new UserError('Compte introuvable.')
  if (account.status !== 'Active') throw new UserError(`Le compte ${account.name} est archivé : réactive-le ou choisis-en un autre.`)
  return account
}

const posAccounts = {
  cash: { type: 'Cash', name: 'Caisse boutique' },
  mobile: { type: 'MobileMoney', name: 'Mobile money' },
  card: { type: 'CreditCard', name: 'Paiement carte' },
} as const

// Compte alimenté par la caisse, retrouvé par sa clé : il peut être renommé.
export async function posAccount(company: { id: string; currency: string }, method: keyof typeof posAccounts) {
  const account = await prisma.bankAccount.upsert({
    where: { companyId_posKey: { companyId: company.id, posKey: method } },
    update: {},
    create: { companyId: company.id, posKey: method, currency: company.currency, ...posAccounts[method] },
  })
  if (account.status !== 'Active') throw new UserError(`Le compte ${account.name} est archivé : réactive-le dans Comptes pour continuer.`)
  return account
}

const accountMethods: Record<string, string> = { Cash: 'Cash', MobileMoney: 'MobileMoney', CreditCard: 'Card' }
export const accountMethod = (type: string) => accountMethods[type] ?? 'BankTransfer'

export async function ensureWarehouse(companyId: string, client: Tx = prisma) {
  const existing = await client.warehouse.findFirst({ where: { companyId }, orderBy: { createdAt: 'asc' } })
  if (existing) return existing
  return client.warehouse.create({ data: { companyId, name: 'Dépôt principal', location: 'Boutique', capacity: 1000 } })
}

// Entrée ou sortie de stock liée à un document. Les services et les lignes
// libres sont ignorés. Renvoie vrai si au moins un article a bougé.
export async function moveStock(tx: Tx, companyId: string, lines: Array<{ itemId?: string | null; quantity: number }>, type: 'In' | 'Out', reference: string, reason: string) {
  const quantities = new Map<string, number>()
  for (const line of lines) if (line.itemId) quantities.set(line.itemId, (quantities.get(line.itemId) ?? 0) + line.quantity)
  if (!quantities.size) return false
  // Ordre fixe : deux documents simultanés ne se bloquent pas mutuellement.
  const items = await tx.catalogItem.findMany({ where: { companyId, id: { in: [...quantities.keys()] }, stock: { not: null } }, select: { id: true, name: true, stock: true }, orderBy: { id: 'asc' } })
  if (!items.length) return false
  const warehouse = await ensureWarehouse(companyId, tx)
  for (const item of items) {
    const moved = quantities.get(item.id)!
    const updated = await tx.catalogItem.updateMany({ where: { id: item.id, ...(type === 'Out' ? { stock: { gte: moved } } : {}) }, data: { stock: { increment: type === 'Out' ? -moved : moved } } })
    if (!updated.count) throw new UserError(`Stock insuffisant pour ${item.name} : ${item.stock} disponible(s), ${moved} demandé(s).`)
    await tx.stockMovement.create({ data: { companyId, warehouseId: warehouse.id, itemId: item.id, type, quantity: moved, reference, reason } })
  }
  return true
}

export async function ensureQuoteSettings(company: { id: string; name: string }) {
  return prisma.quoteSettings.upsert({
    where: { companyId: company.id },
    update: {},
    create: { companyId: company.id, legalName: company.name, paymentTerms: 'Validité 30 jours. Paiement selon accord commercial.' },
  })
}

export async function assertCustomer(companyId: string, customerId?: string | null) {
  if (!customerId) return
  if (!(await prisma.customer.count({ where: { id: customerId, companyId } }))) throw new UserError('Client introuvable.')
}

export async function assertItems(companyId: string, itemIds: Array<string | null | undefined>) {
  const ids = Array.from(new Set(itemIds.filter((itemId): itemId is string => Boolean(itemId))))
  if (!ids.length) return
  if ((await prisma.catalogItem.count({ where: { companyId, id: { in: ids } } })) !== ids.length) throw new UserError('Article introuvable.')
}

export function documentTotals(lines: Array<{ quantity: number; unitPrice: number }>, discountRate: number, taxRate: number) {
  const totals = computeDocumentTotals(lines, discountRate, taxRate)
  if (totals.subtotal > maxAmount || totals.total > maxAmount) throw new UserError('Le total du document dépasse 2 000 000 000.')
  return totals
}

export function linesCreate(lines: Array<z.output<typeof documentLine>>) {
  return lines.map((line, index) => ({
    itemId: line.itemId || null,
    description: line.description,
    quantity: line.quantity,
    unitPrice: Math.round(line.unitPrice),
    totalCents: line.quantity * Math.round(line.unitPrice),
    sortOrder: index,
  }))
}

export function draftNumber() {
  return `BROUILLON-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
}

// Sens d'une opération sur le solde du compte. Refund = remboursement d'un ticket.
export function signedAmount(type: string, value: number) {
  return ['Income', 'TransferIn', 'Opening'].includes(type) ? value : -value
}

// Supprime un paiement et son opération, et corrige le solde du compte.
export async function removePayment(tx: Tx, payment: { id: string; accountId: string; transactionId: string | null; amount: number }, direction: 'In' | 'Out') {
  const removed = await tx.payment.deleteMany({ where: { id: payment.id } })
  if (!removed.count) throw new UserError('Ce paiement vient d’être annulé. Recharge la page.')
  if (!payment.transactionId) return
  await tx.transaction.delete({ where: { id: payment.transactionId } })
  await tx.bankAccount.update({ where: { id: payment.accountId }, data: { balance: { increment: direction === 'In' ? -payment.amount : payment.amount } } })
}
