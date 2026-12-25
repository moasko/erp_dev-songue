'use server'

import { z } from 'zod'
import { requireAccess } from '../access'
import { action } from '../action'
import { prisma } from '../db'
import { UserError } from '../errors'
import type { Tx } from '../helpers'
import { assertCustomer, assertItems, audit, documentTotals, draftNumber, findActiveAccount, linesCreate, moveStock, nextDocumentReference, removePayment } from '../helpers'
import { amount, documentLine, id, longText, parseDate, paymentMethods, positiveAmount, quantity, rate, shortText } from '../inputs'

const salesInvoiceInput = z.object({
  customerId: z.string().max(64).optional(),
  customerName: shortText.optional(),
  customerPhone: shortText.optional(),
  dueDate: z.string().optional(),
  discountRate: rate.default(0),
  taxRate: rate.default(0),
  notes: longText.optional(),
  lines: z.array(documentLine).min(1).max(300),
  issue: z.boolean().default(false),
})

async function resolveInvoiceCustomer(tx: Tx, companyId: string, customerId?: string, customerName?: string, customerPhone?: string) {
  if (customerId) return customerId
  if (!customerName) return null
  return (await tx.customer.create({ data: { companyId, name: customerName, phone: customerPhone || null } })).id
}

const invoiceInclude = {
  customer: true,
  lines: { orderBy: { sortOrder: 'asc' as const } },
  payments: { include: { account: { select: { id: true, name: true } } }, orderBy: { date: 'desc' as const } },
}

// Un brouillon ne peut être émis ou modifié qu'une fois : la ligne est verrouillée
// par cette écriture, un second appel simultané trouve un statut déjà changé.
// L'émission sort les articles du catalogue du stock, comme une vente en caisse.
async function takeStock(tx: Tx, companyId: string, invoice: { id: string; number: string; lines: Array<{ itemId: string | null; quantity: number }> }) {
  if (await moveStock(tx, companyId, invoice.lines, 'Out', invoice.number, 'Vente facturée')) {
    await tx.salesInvoice.update({ where: { id: invoice.id }, data: { stockedAt: new Date() } })
  }
}

async function claimDraft(tx: Tx, invoiceId: string) {
  const claimed = await tx.salesInvoice.updateMany({ where: { id: invoiceId, status: 'Draft' }, data: { updatedAt: new Date() } })
  if (!claimed.count) throw new UserError('Cette facture vient d’être émise ou supprimée. Recharge la page.')
}

export const createSalesInvoice = action(salesInvoiceInput, async (data) => {
    const access = await requireAccess('invoice.create')
    const { company } = access
    await assertItems(company.id, data.lines.map((line) => line.itemId))
    await assertCustomer(company.id, data.customerId)
    const totals = documentTotals(data.lines, data.discountRate, data.taxRate)
    if (data.issue && totals.total <= 0) throw new UserError('Une facture émise doit avoir un montant positif.')

    return prisma.$transaction(async (tx) => {
      const customerId = await resolveInvoiceCustomer(tx, company.id, data.customerId, data.customerName, data.customerPhone)
      const number = data.issue ? await nextDocumentReference(tx, company.id, 'sales_invoice') : draftNumber()
      const now = new Date()
      const invoice = await tx.salesInvoice.create({
        data: {
          companyId: company.id,
          customerId,
          number,
          status: data.issue ? 'Sent' : 'Draft',
          issueDate: now,
          issuedAt: data.issue ? now : null,
          dueDate: data.dueDate ? parseDate(data.dueDate) : null,
          subtotalCents: totals.subtotal,
          discountRate: data.discountRate,
          discountCents: totals.discount,
          taxRate: data.taxRate,
          taxCents: totals.tax,
          totalCents: totals.total,
          currency: company.currency,
          notes: data.notes || null,
          lines: { create: linesCreate(data.lines) },
        },
        include: invoiceInclude,
      })
      if (data.issue) await takeStock(tx, company.id, invoice)
      await audit(tx, access, data.issue ? 'invoice.issued' : 'invoice.created', 'SalesInvoice', invoice.id, { number, total: totals.total })
      return invoice
    })
  })

export const updateSalesInvoice = action(salesInvoiceInput.extend({ invoiceId: id }), async (data) => {
    const access = await requireAccess('invoice.update')
    const { company } = access
    const existing = await prisma.salesInvoice.findFirst({ where: { id: data.invoiceId, companyId: company.id } })
    if (!existing) throw new UserError('Facture introuvable.')
    if (existing.status !== 'Draft') throw new UserError('Seul un brouillon peut être modifié. Annule la facture pour en refaire une.')
    await assertItems(company.id, data.lines.map((line) => line.itemId))
    await assertCustomer(company.id, data.customerId)
    const totals = documentTotals(data.lines, data.discountRate, data.taxRate)
    if (data.issue && totals.total <= 0) throw new UserError('Une facture émise doit avoir un montant positif.')

    return prisma.$transaction(async (tx) => {
      await claimDraft(tx, existing.id)
      const customerId = await resolveInvoiceCustomer(tx, company.id, data.customerId, data.customerName, data.customerPhone)
      await tx.salesInvoiceLine.deleteMany({ where: { invoiceId: existing.id } })
      const now = new Date()
      const invoice = await tx.salesInvoice.update({
        where: { id: existing.id },
        data: {
          customerId,
          number: data.issue ? await nextDocumentReference(tx, company.id, 'sales_invoice') : existing.number,
          status: data.issue ? 'Sent' : 'Draft',
          issueDate: data.issue ? now : existing.issueDate,
          issuedAt: data.issue ? now : null,
          dueDate: data.dueDate ? parseDate(data.dueDate) : null,
          subtotalCents: totals.subtotal,
          discountRate: data.discountRate,
          discountCents: totals.discount,
          taxRate: data.taxRate,
          taxCents: totals.tax,
          totalCents: totals.total,
          currency: company.currency,
          notes: data.notes || null,
          lines: { create: linesCreate(data.lines) },
        },
        include: invoiceInclude,
      })
      if (data.issue) await takeStock(tx, company.id, invoice)
      await audit(tx, access, data.issue ? 'invoice.issued' : 'invoice.updated', 'SalesInvoice', invoice.id, { number: invoice.number, total: totals.total })
      return invoice
    })
  })

export const issueSalesInvoice = action(z.object({ invoiceId: id }), async (data) => {
    const access = await requireAccess('invoice.update')
    const { company } = access
    const existing = await prisma.salesInvoice.findFirst({ where: { id: data.invoiceId, companyId: company.id } })
    if (!existing) throw new UserError('Facture introuvable.')
    if (existing.status !== 'Draft') throw new UserError('Cette facture est déjà émise.')
    if (existing.totalCents <= 0) throw new UserError('Une facture émise doit avoir un montant positif.')
    return prisma.$transaction(async (tx) => {
      const now = new Date()
      await claimDraft(tx, existing.id)
      const number = await nextDocumentReference(tx, company.id, 'sales_invoice')
      const invoice = await tx.salesInvoice.update({ where: { id: existing.id }, data: { number, status: 'Sent', issueDate: now, issuedAt: now }, include: invoiceInclude })
      await takeStock(tx, company.id, invoice)
      await audit(tx, access, 'invoice.issued', 'SalesInvoice', invoice.id, { number, total: invoice.totalCents })
      return invoice
    })
  })

export const recordSalesInvoicePayment = action(z.object({
    invoiceId: id,
    accountId: id,
    amount: positiveAmount,
    method: z.enum(paymentMethods),
    date: z.string().optional(),
    reference: shortText.optional(),
  }), async (data) => {
    const access = await requireAccess('invoice.update')
    const { company } = access
    const invoice = await prisma.salesInvoice.findFirst({ where: { id: data.invoiceId, companyId: company.id }, include: { customer: true } })
    if (!invoice) throw new UserError('Facture introuvable.')
    if (!['Sent', 'PartiallyPaid', 'Overdue'].includes(invoice.status)) throw new UserError('Seule une facture émise et non soldée peut recevoir un paiement.')
    const account = await findActiveAccount(company.id, data.accountId)
    const amount = Math.round(data.amount)
    const remaining = invoice.totalCents - invoice.paidCents
    if (amount > remaining) throw new UserError('Le montant dépasse le reste à payer.')
    const date = data.date ? parseDate(data.date) : new Date()

    return prisma.$transaction(async (tx) => {
      // Garde concurrente : le paiement n'est accepte que si le déjà-paye n'a
      // pas change entre la lecture et l'ecriture.
      const paid = await tx.salesInvoice.updateMany({
        where: { id: invoice.id, paidCents: invoice.paidCents, status: { in: ['Sent', 'PartiallyPaid', 'Overdue'] } },
        data: { paidCents: { increment: amount }, status: amount === remaining ? 'Paid' : 'PartiallyPaid' },
      })
      if (!paid.count) throw new UserError('La facture a été modifiée entre-temps. Recharge la page.')
      const transaction = await tx.transaction.create({
        data: {
          companyId: company.id, accountId: account.id, date,
          description: invoice.customer ? `${invoice.customer.name} - ${invoice.number}` : `Facture ${invoice.number}`,
          amount, type: 'Income', category: 'Ventes', reference: invoice.number, status: 'Completed',
        },
      })
      await tx.payment.create({
        data: {
          companyId: company.id, accountId: account.id, transactionId: transaction.id, salesInvoiceId: invoice.id,
          date, amount, direction: 'In', method: data.method, reference: data.reference || invoice.number,
        },
      })
      await tx.bankAccount.update({ where: { id: account.id }, data: { balance: { increment: amount } } })
      await audit(tx, access, 'invoice.payment_recorded', 'SalesInvoice', invoice.id, { number: invoice.number, amount, method: data.method })
      return tx.salesInvoice.findUniqueOrThrow({ where: { id: invoice.id }, include: invoiceInclude })
    })
  })

// Corrige un paiement saisi par erreur : l'argent ressort du compte et la
// facture redevient à payer.
export const cancelSalesInvoicePayment = action(z.object({ paymentId: id }), async (data) => {
    const access = await requireAccess('invoice.update')
    const payment = await prisma.payment.findFirst({ where: { id: data.paymentId, companyId: access.company.id, salesInvoiceId: { not: null } }, include: { salesInvoice: true } })
    if (!payment?.salesInvoice) throw new UserError('Paiement introuvable.')
    const invoice = payment.salesInvoice
    await prisma.$transaction(async (tx) => {
      await removePayment(tx, payment, 'In')
      const updated = await tx.salesInvoice.update({ where: { id: invoice.id }, data: { paidCents: { decrement: payment.amount } } })
      await tx.salesInvoice.update({ where: { id: invoice.id }, data: { status: updated.paidCents > 0 ? 'PartiallyPaid' : 'Sent' } })
      await audit(tx, access, 'invoice.payment_cancelled', 'SalesInvoice', invoice.id, { number: invoice.number, amount: payment.amount })
    })
    return { ok: true }
  })

export const cancelSalesInvoice = action(z.object({ invoiceId: id }), async (data) => {
    const access = await requireAccess('invoice.update')
    const { company } = access
    const invoice = await prisma.salesInvoice.findFirst({ where: { id: data.invoiceId, companyId: company.id } })
    if (!invoice) throw new UserError('Facture introuvable.')
    if (invoice.status === 'Draft') throw new UserError('Un brouillon se supprime, il ne s’annule pas.')
    if (invoice.status === 'Cancelled') throw new UserError('Cette facture est déjà annulée.')
    if (invoice.paidCents > 0) throw new UserError('Cette facture a déjà reçu des paiements : annule-les d’abord.')
    return prisma.$transaction(async (tx) => {
      const claimed = await tx.salesInvoice.updateMany({ where: { id: invoice.id, paidCents: 0, status: { not: 'Cancelled' } }, data: { updatedAt: new Date() } })
      if (!claimed.count) throw new UserError('La facture a été modifiée entre-temps. Recharge la page.')
      const result = await tx.salesInvoice.update({ where: { id: invoice.id }, data: { status: 'Cancelled', cancelledAt: new Date() }, include: invoiceInclude })
      if (invoice.stockedAt) await moveStock(tx, company.id, result.lines, 'In', invoice.number, 'Facture annulée')
      await audit(tx, access, 'invoice.cancelled', 'SalesInvoice', invoice.id, { number: invoice.number })
      return result
    })
  })

export const deleteSalesInvoice = action(z.object({ invoiceId: id }), async (data) => {
    const access = await requireAccess('invoice.delete')
    const { company } = access
    const invoice = await prisma.salesInvoice.findFirst({ where: { id: data.invoiceId, companyId: company.id } })
    if (!invoice) throw new UserError('Facture introuvable.')
    if (invoice.status !== 'Draft') throw new UserError('Une facture émise ne peut pas être supprimée : annule-la.')
    await prisma.$transaction(async (tx) => {
      await audit(tx, access, 'invoice.deleted', 'SalesInvoice', invoice.id, { number: invoice.number })
      await tx.salesInvoice.delete({ where: { id: invoice.id } })
    })
    return { ok: true }
  })

export const createInvoiceFromQuote = action(z.object({ quoteId: id }), async (data) => {
    const access = await requireAccess('invoice.create')
    const { company } = access
    const quote = await prisma.quote.findFirst({
      where: { id: data.quoteId, companyId: company.id },
      include: { lines: { orderBy: { sortOrder: 'asc' } }, invoices: { where: { status: { not: 'Cancelled' } }, select: { id: true } } },
    })
    if (!quote) throw new UserError('Devis introuvable.')
    if (['Rejected', 'Expired'].includes(quote.status)) throw new UserError('Un devis refusé ou expiré ne peut pas être facturé.')
    if (quote.invoices.length) throw new UserError('Ce devis a déjà été facturé.')
    const totals = documentTotals(quote.lines, quote.discountRate, quote.taxRate)

    return prisma.$transaction(async (tx) => {
      // Verrou sur le devis : deux clics simultanés ne créent pas deux factures.
      await tx.quote.update({ where: { id: quote.id }, data: { updatedAt: new Date() } })
      if (await tx.salesInvoice.count({ where: { quoteId: quote.id, status: { not: 'Cancelled' } } })) throw new UserError('Ce devis a déjà été facturé.')
      const invoice = await tx.salesInvoice.create({
        data: {
          companyId: company.id,
          customerId: quote.customerId,
          quoteId: quote.id,
          number: draftNumber(),
          status: 'Draft',
          // Trente jours par défaut, à ajuster dans le brouillon : sans échéance, pas de relance.
          dueDate: new Date(Date.now() + 30 * 86_400_000),
          subtotalCents: totals.subtotal,
          discountRate: quote.discountRate,
          discountCents: totals.discount,
          taxRate: quote.taxRate,
          taxCents: totals.tax,
          totalCents: totals.total,
          currency: company.currency,
          notes: quote.notes,
          lines: { create: quote.lines.map((line) => ({ itemId: line.itemId, description: line.description, quantity: line.quantity, unitPrice: line.unitPrice, totalCents: line.totalCents, sortOrder: line.sortOrder })) },
        },
        include: invoiceInclude,
      })
      if (quote.status !== 'Accepted') {
        await tx.quote.update({ where: { id: quote.id }, data: { status: 'Accepted', acceptedAt: new Date() } })
      }
      await audit(tx, access, 'invoice.created_from_quote', 'SalesInvoice', invoice.id, { quote: quote.reference })
      return invoice
    })
  })
