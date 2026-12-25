'use server'

import { z } from 'zod'
import { requireAccess } from '../access'
import { action } from '../action'
import { prisma } from '../db'
import { UserError } from '../errors'
import type { Tx } from '../helpers'
import { accountMethod, assertItems, audit, findActiveAccount, moveStock, nextDocumentReference, posAccount, removePayment } from '../helpers'
import { amount, id, longText, maxAmount, optionalEmail, parseDate, paymentMethods, positiveAmount, quantity, requiredText, shortText } from '../inputs'

export const createPurchaseInvoice = action(z.object({
    accountId: shortText.optional(),
    vendorName: requiredText,
    reference: shortText.optional(),
    category: requiredText,
    // Sans articles, le montant TTC est saisi ; avec articles, il est calculé.
    amount: amount.default(0),
    taxAmount: amount.default(0),
    lines: z.array(z.object({ itemId: id, quantity, unitCost: amount })).max(200).default([]),
    status: z.enum(['Pending', 'Paid']).default('Paid'),
    notes: longText.optional(),
    issueDate: z.string().optional(),
    dueDate: z.string().optional(),
  }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    const issueDate = data.issueDate ? parseDate(data.issueDate) : new Date()
    const account = data.status !== 'Paid' ? null
      : data.accountId ? await findActiveAccount(company.id, data.accountId) : await posAccount(company, 'cash')

    await assertItems(company.id, data.lines.map((line) => line.itemId))
    if (new Set(data.lines.map((line) => line.itemId)).size !== data.lines.length) throw new UserError('Un article est présent deux fois : regroupe les quantités.')
    const items = new Map((await prisma.catalogItem.findMany({ where: { id: { in: data.lines.map((line) => line.itemId) } } })).map((item) => [item.id, item]))
    const lines = data.lines.map((line, sortOrder) => ({ itemId: line.itemId, name: items.get(line.itemId)!.name, quantity: line.quantity, unitCost: Math.round(line.unitCost), totalCents: line.quantity * Math.round(line.unitCost), sortOrder }))
    const taxCents = Math.round(data.taxAmount)
    const amount = lines.length ? lines.reduce((sum, line) => sum + line.totalCents, taxCents) : Math.round(data.amount)
    if (amount <= 0) throw new UserError('Le montant doit être supérieur à zéro.')
    if (amount > maxAmount) throw new UserError('Le total de la facture est trop élevé.')
    if (taxCents >= amount) throw new UserError('La TVA doit être inférieure au montant total.')
    const vendor = await prisma.vendor.findFirst({
      where: { companyId: company.id, name: data.vendorName.trim() },
    })

    return prisma.$transaction(async (tx) => {
      // La reference fournisseur saisie est conservee ; sinon numero interne.
      const reference = data.reference?.trim() || await nextDocumentReference(tx, company.id, 'purchase_invoice')
      const invoice = await tx.purchaseInvoice.create({
        data: {
          companyId: company.id,
          vendorId: vendor?.id ?? null,
          vendorName: data.vendorName.trim(),
          reference,
          category: data.category.trim(),
          totalCents: amount,
          taxCents,
          lines: { create: lines },
          currency: company.currency,
          paidCents: data.status === 'Paid' ? amount : 0,
          status: data.status,
          notes: data.notes?.trim() || null,
          issueDate,
          dueDate: data.dueDate ? parseDate(data.dueDate) : null,
        },
        include: { vendor: true },
      })

      if (lines.length) {
        await moveStock(tx, company.id, lines, 'In', reference, `Achat ${invoice.vendorName}`)
        // Le prix d'achat suit la dernière facture.
        for (const line of lines) await tx.catalogItem.update({ where: { id: line.itemId }, data: { cost: line.unitCost } })
      }

      if (account) {
        const transaction = await tx.transaction.create({
          data: {
            companyId: company.id,
            accountId: account.id,
            date: issueDate,
            description: `${invoice.vendorName} - ${invoice.reference}`,
            amount,
            type: 'Expense',
            category: invoice.category,
            reference,
            status: 'Completed',
          },
        })
        await tx.payment.create({
          data: {
            companyId: company.id,
            accountId: account.id,
            transactionId: transaction.id,
            purchaseInvoiceId: invoice.id,
            amount,
            direction: 'Out',
            date: issueDate,
            method: accountMethod(account.type),
            reference,
          },
        })
        await tx.bankAccount.update({
          where: { id: account.id },
          data: { balance: { decrement: amount } },
        })
      }

      await audit(tx, access, 'purchase_invoice.created', 'PurchaseInvoice', invoice.id, { reference, total: amount })
      return invoice
    })
  })

const vendorInput = z.object({
  name: requiredText,
  category: requiredText,
  owner: shortText.default(''),
  city: shortText.default(''),
  email: optionalEmail,
  phone: shortText.default(''),
  contract: shortText.default(''),
  paymentTerms: shortText.default(''),
})

export const createVendor = action(vendorInput, async (data) => {
  const access = await requireAccess('finance.manage')
  if (await prisma.vendor.count({ where: { companyId: access.company.id, name: data.name } })) throw new UserError('Un fournisseur porte déjà ce nom.')
  return prisma.$transaction(async (tx) => {
    const vendor = await tx.vendor.create({
      data: { companyId: access.company.id, ...data, email: data.email ?? '', spend: '', orders: 0, onTime: 100, quality: 100, risk: 'Faible', status: 'Actif', nextReview: '' },
    })
    await audit(tx, access, 'vendor.created', 'Vendor', vendor.id, { name: vendor.name })
    return vendor
  })
})

export const updateVendor = action(vendorInput.partial().extend({
  id,
  status: z.enum(['Strategique', 'Actif', 'A surveiller', 'Suspendu']).optional(),
  risk: z.enum(['Faible', 'Moyen', 'Eleve']).optional(),
}), async ({ id: vendorId, ...changes }) => {
  const access = await requireAccess('finance.manage')
  return prisma.$transaction(async (tx) => {
    const vendor = await tx.vendor.update({ where: { id: vendorId, companyId: access.company.id }, data: changes })
    if (changes.name) await tx.purchaseInvoice.updateMany({ where: { vendorId }, data: { vendorName: vendor.name } })
    await audit(tx, access, 'vendor.updated', 'Vendor', vendor.id, { name: vendor.name, status: vendor.status })
    return vendor
  })
})

export const deleteVendor = action(z.object({ id }), async (data) => {
  const access = await requireAccess('finance.manage')
  const vendor = await prisma.vendor.findFirst({ where: { id: data.id, companyId: access.company.id }, include: { _count: { select: { purchaseInvoices: true } } } })
  if (!vendor) throw new UserError('Fournisseur introuvable.')
  if (vendor._count.purchaseInvoices) throw new UserError(`${vendor.name} a déjà des factures : suspends-le plutôt que de le supprimer.`)
  await prisma.$transaction(async (tx) => {
    await audit(tx, access, 'vendor.deleted', 'Vendor', vendor.id, { name: vendor.name })
    await tx.vendor.delete({ where: { id: vendor.id } })
  })
  return { ok: true }
})

async function findPurchaseInvoice(companyId: string, invoiceId: string) {
  const invoice = await prisma.purchaseInvoice.findFirst({ where: { id: invoiceId, companyId } })
  if (!invoice) throw new UserError('Facture d’achat introuvable.')
  return invoice
}

// Verrouille la facture tant qu'aucun paiement n'a été enregistré.
async function claimUnpaid(tx: Tx, invoiceId: string) {
  const claimed = await tx.purchaseInvoice.updateMany({ where: { id: invoiceId, paidCents: 0 }, data: { updatedAt: new Date() } })
  if (!claimed.count) throw new UserError('Un paiement vient d’être enregistré sur cette facture. Recharge la page.')
}

// Annuler un achat ressort du stock les articles reçus. Refusé s'ils sont déjà vendus.
async function returnGoods(tx: Tx, invoice: { id: string; companyId: string; reference: string; status: string }) {
  const current = await tx.purchaseInvoice.findUniqueOrThrow({ where: { id: invoice.id }, include: { lines: true } })
  if (current.status !== 'Cancelled') await moveStock(tx, invoice.companyId, current.lines, 'Out', invoice.reference, 'Achat annulé')
}

export const cancelPurchaseInvoicePayment = action(z.object({ paymentId: id }), async (data) => {
    const access = await requireAccess('finance.manage')
    const payment = await prisma.payment.findFirst({ where: { id: data.paymentId, companyId: access.company.id, purchaseInvoiceId: { not: null } }, include: { purchaseInvoice: true } })
    if (!payment?.purchaseInvoice) throw new UserError('Paiement introuvable.')
    const invoice = payment.purchaseInvoice
    await prisma.$transaction(async (tx) => {
      await removePayment(tx, payment, 'Out')
      const updated = await tx.purchaseInvoice.update({ where: { id: invoice.id }, data: { paidCents: { decrement: payment.amount } } })
      await tx.purchaseInvoice.update({ where: { id: invoice.id }, data: { status: updated.paidCents > 0 ? 'PartiallyPaid' : 'Pending' } })
      await audit(tx, access, 'purchase_invoice.payment_cancelled', 'PurchaseInvoice', invoice.id, { reference: invoice.reference, amount: payment.amount })
    })
    return { ok: true }
  })

export const updatePurchaseInvoice = action(z.object({
    invoiceId: id,
    vendorName: requiredText,
    reference: requiredText,
    category: requiredText,
    amount: positiveAmount,
    taxAmount: amount.default(0),
    issueDate: z.string().optional(),
    dueDate: z.string().optional(),
    notes: longText.optional(),
  }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    const invoice = await findPurchaseInvoice(company.id, data.invoiceId)
    if (invoice.paidCents > 0) throw new UserError('Cette facture a déjà des paiements : elle ne peut plus être modifiée.')
    if (invoice.status === 'Cancelled') throw new UserError('Une facture annulée ne se modifie pas.')
    // Les articles reçus fixent le montant : il ne change pas sans eux.
    const hasLines = Boolean(await prisma.purchaseInvoiceLine.count({ where: { invoiceId: invoice.id } }))
    if (hasLines && Math.round(data.amount) !== invoice.totalCents) throw new UserError('Le montant vient des articles reçus : annule la facture pour la refaire.')
    if (!hasLines && Math.round(data.taxAmount) >= Math.round(data.amount)) throw new UserError('La TVA doit être inférieure au montant total.')
    const vendor = await prisma.vendor.findFirst({ where: { companyId: company.id, name: data.vendorName } })
    const updated = await prisma.purchaseInvoice.update({
      where: { id: invoice.id },
      data: {
        vendorId: vendor?.id ?? null,
        vendorName: data.vendorName,
        reference: data.reference,
        category: data.category,
        ...(hasLines ? {} : { totalCents: Math.round(data.amount), taxCents: Math.round(data.taxAmount) }),
        issueDate: data.issueDate ? parseDate(data.issueDate) : invoice.issueDate,
        dueDate: data.dueDate ? parseDate(data.dueDate) : null,
        notes: data.notes || null,
      },
    })
    await audit(prisma, access, 'purchase_invoice.updated', 'PurchaseInvoice', invoice.id, { reference: updated.reference, total: updated.totalCents })
    return updated
  })

export const recordPurchaseInvoicePayment = action(z.object({
    invoiceId: id,
    accountId: id,
    amount: positiveAmount,
    method: z.enum(paymentMethods),
    date: z.string().optional(),
    reference: shortText.optional(),
  }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    const invoice = await findPurchaseInvoice(company.id, data.invoiceId)
    if (!['Pending', 'PartiallyPaid', 'Overdue'].includes(invoice.status)) throw new UserError('Cette facture n’a plus rien à payer.')
    const account = await findActiveAccount(company.id, data.accountId)
    const amount = Math.round(data.amount)
    const remaining = invoice.totalCents - invoice.paidCents
    if (amount > remaining) throw new UserError('Le montant dépasse le reste à payer.')
    const date = data.date ? parseDate(data.date) : new Date()

    return prisma.$transaction(async (tx) => {
      const paid = await tx.purchaseInvoice.updateMany({
        where: { id: invoice.id, paidCents: invoice.paidCents },
        data: { paidCents: { increment: amount }, status: amount === remaining ? 'Paid' : 'PartiallyPaid' },
      })
      if (!paid.count) throw new UserError('La facture a été modifiée entre-temps. Recharge la page.')
      const transaction = await tx.transaction.create({
        data: { companyId: company.id, accountId: account.id, date, description: `${invoice.vendorName} - ${invoice.reference}`, amount, type: 'Expense', category: invoice.category, reference: invoice.reference, status: 'Completed' },
      })
      await tx.payment.create({
        data: { companyId: company.id, accountId: account.id, transactionId: transaction.id, purchaseInvoiceId: invoice.id, date, amount, direction: 'Out', method: data.method, reference: data.reference || invoice.reference },
      })
      await tx.bankAccount.update({ where: { id: account.id }, data: { balance: { decrement: amount } } })
      await audit(tx, access, 'purchase_invoice.payment_recorded', 'PurchaseInvoice', invoice.id, { reference: invoice.reference, amount, method: data.method })
      return { ok: true }
    })
  })

export const cancelPurchaseInvoice = action(z.object({ invoiceId: id }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    const invoice = await findPurchaseInvoice(company.id, data.invoiceId)
    if (invoice.status === 'Cancelled') throw new UserError('Cette facture est déjà annulée.')
    if (invoice.paidCents > 0) throw new UserError('Cette facture a déjà des paiements : annule-les d’abord.')
    await prisma.$transaction(async (tx) => {
      await claimUnpaid(tx, invoice.id)
      await returnGoods(tx, invoice)
      await tx.purchaseInvoice.update({ where: { id: invoice.id }, data: { status: 'Cancelled' } })
      await audit(tx, access, 'purchase_invoice.cancelled', 'PurchaseInvoice', invoice.id, { reference: invoice.reference })
    })
    return { ok: true }
  })

export const deletePurchaseInvoice = action(z.object({ invoiceId: id }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    const invoice = await findPurchaseInvoice(company.id, data.invoiceId)
    // Les paiements sont supprimes en cascade avec la facture, mais pas leurs
    // transactions ni l'effet sur le solde : interdit des qu'un paiement existe.
    if (invoice.paidCents > 0) throw new UserError('Cette facture a déjà des paiements : annule-les d’abord.')
    await prisma.$transaction(async (tx) => {
      await claimUnpaid(tx, invoice.id)
      await returnGoods(tx, invoice)
      await audit(tx, access, 'purchase_invoice.deleted', 'PurchaseInvoice', invoice.id, { reference: invoice.reference, total: invoice.totalCents })
      await tx.purchaseInvoice.delete({ where: { id: invoice.id } })
    })
    return { ok: true }
  })
