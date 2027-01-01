import 'server-only'
import { requireAccess } from '../access'
import { prisma } from '../db'
import { activity, dailyFlows } from './reports'
import type { Prisma } from '@prisma/client'

export type DashboardTodo = {
  id: string
  kind: 'negative_account' | 'overdue_invoice' | 'supplier_due' | 'low_stock' | 'stale_pos_session' | 'expiring_quote' | 'draft_invoices'
  title: string
  detail: string
  amount?: number
  to: string
  tone: 'red' | 'amber' | 'blue'
}

export async function getDashboardData() {
    // Ouvert a tout membre : chaque bloc n'est calcule que si l'utilisateur a
    // la permission du module concerne (un vendeur voit ses ventes, pas la
    // tresorerie).
    const { user, company, can } = await requireAccess()
    const canFinance = can('finance.read')
    const canInvoices = can('invoice.read')
    const canStock = can('inventory.read')
    const canPos = can('pos.read')
    const canCrm = can('customer.read')

    const now = new Date()
    const today = new Date(now)
    today.setHours(0, 0, 0, 0)
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1)
    const inSevenDays = new Date(today)
    inSevenDays.setDate(inSevenDays.getDate() + 7)
    const inThreeDays = new Date(today)
    inThreeDays.setDate(inThreeDays.getDate() + 3)

    // Stock bas = stock <= seuil (seuil absent traite comme 0), calcule en SQL
    // plutot qu'en chargeant tout le catalogue cote Node.
    const lowStockWhere: Prisma.CatalogItemWhereInput = {
      companyId: company.id,
      type: 'Product',
      status: 'Active',
      stock: { not: null },
      OR: [
        { minStockLevel: { not: null }, stock: { lte: prisma.catalogItem.fields.minStockLevel } },
        { minStockLevel: null, stock: { lte: 0 } },
      ],
    }

    const none = Promise.resolve(null)
    const [
      accounts, monthFlows, todaySales,
      overdueInvoices, draftInvoices, dueSupplierInvoices,
      lowStock, lowStockCount, staleSession, expiringQuotes,
      setup, flows, topProducts,
    ] = await Promise.all([
      canFinance ? prisma.bankAccount.findMany({ where: { companyId: company.id, status: 'Active' }, select: { id: true, name: true, balance: true }, orderBy: { balance: 'asc' } }) : none,
      canFinance ? prisma.transaction.groupBy({ by: ['type'], where: { companyId: company.id, ...activity, date: { gte: monthStart } }, _sum: { amount: true } }) : none,
      canPos ? prisma.posTicket.aggregate({ where: { companyId: company.id, status: 'Completed', createdAt: { gte: today } }, _sum: { totalCents: true }, _count: { _all: true } }) : none,
      canInvoices ? prisma.salesInvoice.findMany({
        where: { companyId: company.id, status: { in: ['Sent', 'PartiallyPaid', 'Overdue'] }, dueDate: { lt: today } },
        include: { customer: { select: { name: true } } },
        orderBy: { dueDate: 'asc' },
        take: 5,
      }) : none,
      canInvoices ? prisma.salesInvoice.count({ where: { companyId: company.id, status: 'Draft' } }) : none,
      canFinance ? prisma.purchaseInvoice.findMany({
        where: { companyId: company.id, status: { in: ['Pending', 'PartiallyPaid', 'Overdue'] }, dueDate: { lte: inSevenDays } },
        orderBy: { dueDate: 'asc' },
        take: 5,
      }) : none,
      canStock ? prisma.catalogItem.findMany({ where: lowStockWhere, orderBy: { stock: 'asc' }, take: 4 }) : none,
      canStock ? prisma.catalogItem.count({ where: lowStockWhere }) : none,
      canPos ? prisma.posSession.findFirst({ where: { companyId: company.id, cashierId: user.id, status: 'Open', openedAt: { lt: today } }, orderBy: { openedAt: 'asc' } }) : none,
      canInvoices ? prisma.quote.findMany({
        where: { companyId: company.id, status: 'Sent', validUntil: { gte: today, lte: inThreeDays } },
        include: { customer: { select: { name: true } } },
        orderBy: { validUntil: 'asc' },
        take: 3,
      }) : none,
      // Premiers pas : de quoi guider une boutique qui demarre.
      Promise.all([
        prisma.catalogItem.count({ where: { companyId: company.id } }),
        prisma.customer.count({ where: { companyId: company.id } }),
        prisma.posTicket.count({ where: { companyId: company.id } }),
        prisma.salesInvoice.count({ where: { companyId: company.id } }),
        prisma.companyMembership.count({ where: { companyId: company.id } }),
      ]),
      canFinance ? dailyFlows(company.id, 30) : none,
      canPos ? prisma.posTicketLine.groupBy({
        by: ['name'],
        where: { ticket: { companyId: company.id, status: 'Completed', createdAt: { gte: monthStart } } },
        _sum: { quantity: true, totalCents: true },
        orderBy: { _sum: { totalCents: 'desc' } },
        take: 5,
      }) : none,
    ])

    const flowSum = (type: string) => monthFlows?.find((row) => row.type === type)?._sum.amount ?? 0
    const todo: DashboardTodo[] = []
    for (const account of (accounts ?? []).filter((entry) => entry.balance < 0)) {
      todo.push({
        id: `acc-${account.id}`, kind: 'negative_account', tone: 'red', to: `/finance/bank-accounts?id=${account.id}`,
        title: `${account.name} : solde négatif`,
        detail: 'Plus de sorties que d’entrées enregistrées. À corriger.',
        amount: account.balance,
      })
    }
    for (const invoice of overdueInvoices ?? []) {
      const days = Math.max(1, Math.round((today.getTime() - new Date(invoice.dueDate!).getTime()) / 86_400_000))
      todo.push({
        id: `inv-${invoice.id}`, kind: 'overdue_invoice', tone: 'red', to: `/invoices?id=${invoice.id}`,
        title: `${invoice.number} · ${invoice.customer?.name ?? 'Client comptoir'}`,
        detail: `En retard de ${days} jour${days > 1 ? 's' : ''}`,
        amount: invoice.totalCents - invoice.paidCents,
      })
    }
    for (const invoice of dueSupplierInvoices ?? []) {
      const overdue = invoice.dueDate! < today
      todo.push({
        id: `pur-${invoice.id}`, kind: 'supplier_due', tone: overdue ? 'red' : 'amber', to: `/purchases/invoices?id=${invoice.id}`,
        title: `Payer ${invoice.vendorName}`,
        detail: `${invoice.reference} · ${overdue ? 'échéance dépassée' : `échéance le ${invoice.dueDate!.toLocaleDateString('fr-FR')}`}`,
        amount: invoice.totalCents - invoice.paidCents,
      })
    }
    if (staleSession) {
      todo.push({
        id: `pos-${staleSession.id}`, kind: 'stale_pos_session', tone: 'amber', to: '/pos/register',
        title: 'Caisse restée ouverte',
        detail: `Ouverte depuis le ${staleSession.openedAt.toLocaleDateString('fr-FR')} : pense à la clôturer.`,
      })
    }
    for (const product of lowStock ?? []) {
      todo.push({
        id: `stk-${product.id}`, kind: 'low_stock', tone: (product.stock ?? 0) <= 0 ? 'red' : 'amber', to: `/inventory?id=${product.id}`,
        title: (product.stock ?? 0) <= 0 ? `Rupture : ${product.name}` : `Stock bas : ${product.name}`,
        detail: `${product.stock ?? 0} en stock, seuil ${product.minStockLevel ?? 0}`,
      })
    }
    for (const quote of expiringQuotes ?? []) {
      todo.push({
        id: `quo-${quote.id}`, kind: 'expiring_quote', tone: 'blue', to: `/quotes?id=${quote.id}`,
        title: `Devis ${quote.reference} bientôt expiré`,
        detail: `${quote.customer?.name ?? 'Client libre'} · valable jusqu'au ${quote.validUntil.toLocaleDateString('fr-FR')}`,
        amount: quote.totalCents,
      })
    }
    if (draftInvoices) {
      todo.push({
        id: 'drafts', kind: 'draft_invoices', tone: 'blue', to: '/invoices',
        title: `${draftInvoices} brouillon${draftInvoices > 1 ? 's' : ''} de facture`,
        detail: 'À vérifier puis émettre.',
      })
    }

    const [itemCount, customerCount, ticketCount, invoiceCount, memberCount] = setup
    return {
      can: { finance: canFinance, invoices: canInvoices, stock: canStock, pos: canPos, crm: canCrm },
      balance: accounts ? accounts.reduce((sum, account) => sum + account.balance, 0) : null,
      monthIncome: flowSum('Income') - flowSum('Refund'),
      monthExpense: flowSum('Expense'),
      todaySales: { total: todaySales?._sum.totalCents ?? 0, count: todaySales?._count._all ?? 0 },
      lowStockCount: lowStockCount ?? 0,
      todo,
      flows: flows ?? [],
      topProducts: (topProducts ?? []).map((row) => ({ name: row.name, quantity: row._sum.quantity ?? 0, total: row._sum.totalCents ?? 0 })),
      setup: {
        hasItems: itemCount > 0,
        hasCustomers: customerCount > 0,
        hasSale: ticketCount + invoiceCount > 0,
        hasTeam: memberCount > 1,
      },
    }
}
