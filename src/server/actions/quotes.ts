'use server'

import { z } from 'zod'
import { requireAccess } from '../access'
import { action } from '../action'
import { prisma } from '../db'
import { UserError } from '../errors'
import { assertCustomer, assertItems, audit, documentTotals, ensureQuoteSettings, linesCreate, nextDocumentReference } from '../helpers'
import { documentLine, id, longText, optionalHexColor, parseDate, rate, requiredText, shortText } from '../inputs'

export const createQuote = action(z.object({
    customerId: shortText.optional(),
    customerName: shortText.optional(),
    customerPhone: shortText.optional(),
    title: requiredText,
    validUntil: requiredText,
    discountRate: rate.default(0),
    taxRate: rate.default(0),
    notes: longText.optional(),
    terms: longText.optional(),
    lines: z.array(documentLine).min(1),
  }), async (data) => {
    const access = await requireAccess('invoice.create')
    const { company } = access
    const settings = await ensureQuoteSettings(company)
    await assertCustomer(company.id, data.customerId)
    await assertItems(company.id, data.lines.map((line) => line.itemId))

    const { subtotal, total } = documentTotals(data.lines, data.discountRate, data.taxRate)

    return prisma.$transaction(async (tx) => {
      const customerId = data.customerId || (data.customerName ? (await tx.customer.create({ data: { companyId: company.id, name: data.customerName, phone: data.customerPhone || null } })).id : null)
      const reference = await nextDocumentReference(tx, company.id, 'quote')
      const quote = await tx.quote.create({
        data: {
          companyId: company.id,
          customerId,
          reference,
          title: data.title.trim(),
          validUntil: parseDate(data.validUntil),
          discountRate: data.discountRate,
          taxRate: data.taxRate,
          subtotalCents: subtotal,
          totalCents: total,
          notes: data.notes?.trim() || null,
          terms: data.terms?.trim() || settings.paymentTerms,
          currency: company.currency,
          lines: { create: linesCreate(data.lines) },
        },
        include: { customer: true, lines: { include: { item: true }, orderBy: { sortOrder: 'asc' } } },
      })
      await audit(tx, access, 'quote.created', 'Quote', quote.id, { reference, total })
      return quote
    })
  })

export const updateQuoteStatus = action(z.object({
    quoteId: id,
    status: z.enum(['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired']),
  }), async (data) => {
    const access = await requireAccess('invoice.update')
    const { company } = access
    const quote = await prisma.quote.findFirst({ where: { id: data.quoteId, companyId: company.id }, include: { invoices: { where: { status: { not: 'Cancelled' } }, select: { id: true } } } })
    if (!quote) throw new UserError('Devis introuvable.')
    // Un devis facturé garde son statut : la facture s'appuie dessus.
    if (quote.invoices.length && data.status !== 'Accepted') throw new UserError('Ce devis a déjà été facturé : annule d’abord la facture.')
    return prisma.$transaction(async (tx) => {
      const updated = await tx.quote.update({
        where: { id: quote.id },
        data: { status: data.status, acceptedAt: data.status === 'Accepted' ? quote.acceptedAt ?? new Date() : null },
      include: { customer: true, lines: { include: { item: true }, orderBy: { sortOrder: 'asc' } } },
      })
      await audit(tx, access, 'quote.status_updated', 'Quote', quote.id, { reference: quote.reference, status: data.status })
      return updated
    })
  })

// Logo et coordonnées viennent de la fiche de l'entreprise (Paramètres).
export const saveQuoteSettings = action(z.object({
    footerNote: longText.optional(),
    paymentTerms: longText.optional(),
    accentColor: optionalHexColor,
  }), async (data) => {
    const { company } = await requireAccess('company.manage')
    await ensureQuoteSettings(company)

    return prisma.quoteSettings.update({
      where: { companyId: company.id },
      data: {
        footerNote: data.footerNote?.trim() || 'Merci pour votre confiance.',
        paymentTerms: data.paymentTerms?.trim() || 'Validité 30 jours. Paiement selon accord commercial.',
        accentColor: data.accentColor?.trim() || '#0f172a',
      },
    })
  })

export const updateQuote = action(z.object({ quoteId: id, customerId: shortText.optional(), title: requiredText,
    validUntil: requiredText, discountRate: rate, taxRate: rate,
    notes: longText.optional(), terms: longText.optional(), lines: z.array(documentLine).min(1),
  }), async (data) => {
    const access = await requireAccess('invoice.update')
    const { company } = access
    const existing = await prisma.quote.findFirst({ where: { id: data.quoteId, companyId: company.id } })
    if (!existing) throw new UserError('Devis introuvable.')
    if (existing.status === 'Accepted') throw new UserError('Un devis accepté ne se modifie pas : duplique-le.')
    await assertCustomer(company.id, data.customerId)
    await assertItems(company.id, data.lines.map((line) => line.itemId))
    const { subtotal, total } = documentTotals(data.lines, data.discountRate, data.taxRate)
    return prisma.$transaction(async (tx) => {
      await tx.quoteLine.deleteMany({ where: { quoteId: existing.id } })
      const quote = await tx.quote.update({ where: { id: existing.id }, data: {
        customerId: data.customerId || null, title: data.title.trim(), validUntil: parseDate(data.validUntil),
        discountRate: data.discountRate, taxRate: data.taxRate, subtotalCents: subtotal, totalCents: total,
        notes: data.notes?.trim() || null, terms: data.terms?.trim() || null,
        lines: { create: linesCreate(data.lines) },
      }, include: { customer: true, lines: { include: { item: true }, orderBy: { sortOrder: 'asc' } } } })
      await audit(tx, access, 'quote.updated', 'Quote', quote.id, { reference: quote.reference, total: quote.totalCents })
      return quote
    })
  })

export const deleteQuote = action(z.object({ quoteId: id }), async (data) => {
    const access = await requireAccess('invoice.delete')
    const { company } = access
    const quote = await prisma.quote.findFirst({ where: { id: data.quoteId, companyId: company.id }, include: { _count: { select: { invoices: true } } } })
    if (!quote) throw new UserError('Devis introuvable.')
    if (quote._count.invoices) throw new UserError('Ce devis est lié à une facture : il ne peut pas être supprimé.')
    if (quote.status === 'Accepted') throw new UserError('Un devis accepté ne peut pas être supprimé.')
    await prisma.$transaction(async (tx) => {
      await audit(tx, access, 'quote.deleted', 'Quote', quote.id, { reference: quote.reference })
      await tx.quote.delete({ where: { id: quote.id } })
    })
    return { ok: true }
  })
