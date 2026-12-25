'use server'

import { z } from 'zod'
import { requireAccess } from '../access'
import { action } from '../action'
import { prisma } from '../db'

export const searchData = action(z.object({ query: z.string().max(100) }), async (data) => {
  const query = data.query.trim()
  if (query.length < 2) return []

  const { company, can } = await requireAccess()
  // La recherche croise plusieurs modules : chaque section respecte la permission de son module.
  // PostgreSQL : `contains` est sensible a la casse par defaut ("kone" ne
  // trouverait pas "Kone Distribution").
  const match = { contains: query, mode: 'insensitive' as const }

  const [customers, items, invoices, transactions, quotes, vendors] = await Promise.all([
    can('customer.read') ? prisma.customer.findMany({
      where: { companyId: company.id, OR: [{ name: match }, { email: match }, { phone: match }] },
      orderBy: { updatedAt: 'desc' },
      take: 5,
    }) : Promise.resolve([]),
    can('inventory.read') ? prisma.catalogItem.findMany({
      where: { companyId: company.id, OR: [{ name: match }, { sku: match }, { description: match }, { supplier: match }] },
      orderBy: { updatedAt: 'desc' },
      take: 5,
    }) : Promise.resolve([]),
    can('invoice.read') ? prisma.salesInvoice.findMany({
      where: { companyId: company.id, OR: [{ number: match }, { customer: { name: match } }] },
      include: { customer: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 5,
    }) : Promise.resolve([]),
    can('finance.read') ? prisma.transaction.findMany({
      where: { companyId: company.id, OR: [{ description: match }, { reference: match }, { category: match }] },
      orderBy: { date: 'desc' },
      take: 5,
    }) : Promise.resolve([]),
    can('invoice.read') ? prisma.quote.findMany({
      where: { companyId: company.id, OR: [{ reference: match }, { title: match }] },
      include: { customer: true },
      orderBy: { updatedAt: 'desc' },
      take: 5,
    }) : Promise.resolve([]),
    can('finance.read') ? prisma.vendor.findMany({
      where: { companyId: company.id, OR: [{ name: match }, { category: match }, { owner: match }, { city: match }] },
      orderBy: { updatedAt: 'desc' },
      take: 5,
    }) : Promise.resolve([]),
  ])

  const transactionLabel = (transaction: { category: string; type: string; reference: string | null }) => {
    if (transaction.category === 'POS') return { type: 'Ticket', to: `/pos/history?q=${encodeURIComponent(transaction.reference ?? '')}` }
    if (transaction.type === 'Expense') return { type: 'Dépense', to: '/finance/expenses' }
    if (transaction.type === 'Income') return { type: 'Entrée', to: '/finance/revenues' }
    return { type: 'Mouvement', to: '/finance' }
  }

  return [
    ...customers.map((customer) => ({
      id: customer.id,
      type: 'Client',
      title: customer.name,
      subtitle: customer.phone ?? customer.email ?? 'Fiche client',
      to: `/crm/customers/${customer.id}`,
    })),
    ...invoices.map((invoice) => ({
      id: invoice.id,
      type: 'Facture',
      title: invoice.status === 'Draft' ? 'Brouillon de facture' : invoice.number,
      subtitle: invoice.customer?.name ?? 'Client comptoir',
      to: `/invoices?id=${invoice.id}`,
    })),
    ...items.map((item) => ({
      id: item.id,
      type: item.type === 'Service' ? 'Service' : 'Produit',
      title: item.name,
      subtitle: `${item.sku} - ${item.status}`,
      to: `/products-services?id=${item.id}`,
    })),
    ...transactions.map((transaction) => ({
      id: transaction.id,
      ...transactionLabel(transaction),
      title: transaction.description,
      subtitle: `${transaction.reference ?? transaction.category} - ${transaction.status}`,
    })),
    ...quotes.map((quote) => ({
      id: quote.id,
      type: 'Devis',
      title: quote.reference,
      subtitle: `${quote.title} - ${quote.customer?.name ?? 'Client libre'}`,
      to: `/quotes?id=${quote.id}`,
    })),
    ...vendors.map((vendor) => ({
      id: vendor.id,
      type: 'Fournisseur',
      title: vendor.name,
      subtitle: `${vendor.category} - ${vendor.status}`,
      to: `/purchases/vendors?id=${vendor.id}`,
    })),
  ].slice(0, 12)
})
