import 'server-only'
import { dayKey, type Period } from '~/utils/period'
import { requireAccess } from '../access'
import { prisma } from '../db'

const flowTypes = ['Income', 'Expense', 'Refund']
// Un apport du gérant remplit la caisse mais n'est pas une vente.
export const activity = { type: { in: flowTypes }, NOT: { type: 'Income', category: 'Apport' } }

export type DailyFlow = { day: string; income: number; expense: number }

// Recettes nettes des remboursements, par jour, jours vides compris.
export async function dailyFlows(companyId: string, days: number): Promise<DailyFlow[]> {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - days + 1)
  const rows = await prisma.transaction.findMany({ where: { companyId, ...activity, date: { gte: start } }, select: { date: true, type: true, amount: true } })
  const byDay = new Map<string, DailyFlow>()
  for (let index = 0; index < days; index += 1) {
    const day = dayKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + index))
    byDay.set(day, { day, income: 0, expense: 0 })
  }
  for (const row of rows) {
    const entry = byDay.get(dayKey(row.date))
    if (!entry) continue
    if (row.type === 'Income') entry.income += row.amount
    else if (row.type === 'Refund') entry.income -= row.amount
    else entry.expense += row.amount
  }
  return [...byDay.values()]
}

export async function getReportsData(period: Period) {
  const { company, can } = await requireAccess('finance.read')
  const companyId = company.id
  const date = { gte: period.start, lte: period.end }
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const yearStart = new Date(now.getFullYear(), now.getMonth() - 11, 1)
  const canInvoices = can('invoice.read')
  const canPos = can('pos.read')

  const [categories, monthly, stockItems, openInvoices, lines, customerInvoices, customerTickets, payables] = await Promise.all([
    prisma.transaction.groupBy({ by: ['type', 'category'], where: { companyId, ...activity, date }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.transaction.findMany({ where: { companyId, ...activity, date: { gte: yearStart } }, select: { date: true, type: true, amount: true } }),
    can('inventory.read') ? prisma.catalogItem.findMany({ where: { companyId, type: 'Product', stock: { gt: 0 } }, select: { stock: true, cost: true } }) : [],
    canInvoices ? prisma.salesInvoice.findMany({ where: { companyId, status: { in: ['Sent', 'PartiallyPaid', 'Overdue'] } }, select: { totalCents: true, paidCents: true, dueDate: true } }) : [],
    canPos ? prisma.posTicketLine.groupBy({ by: ['name'], where: { ticket: { companyId, status: 'Completed', createdAt: date } }, _sum: { quantity: true, totalCents: true }, orderBy: { _sum: { totalCents: 'desc' } }, take: 200 }) : [],
    canInvoices ? prisma.salesInvoice.groupBy({ by: ['customerId'], where: { companyId, customerId: { not: null }, status: { notIn: ['Draft', 'Cancelled'] }, issueDate: date }, _sum: { totalCents: true } }) : [],
    canPos ? prisma.posTicket.groupBy({ by: ['customerId'], where: { companyId, customerId: { not: null }, status: 'Completed', createdAt: date }, _sum: { totalCents: true } }) : [],
    prisma.purchaseInvoice.aggregate({ where: { companyId, status: { in: ['Pending', 'PartiallyPaid', 'Overdue'] } }, _sum: { totalCents: true, paidCents: true } }),
  ])

  const invoiceLines = canInvoices
    ? await prisma.salesInvoiceLine.groupBy({ by: ['description'], where: { invoice: { companyId, status: { notIn: ['Draft', 'Cancelled'] }, issueDate: date } }, _sum: { quantity: true, totalCents: true }, orderBy: { _sum: { totalCents: 'desc' } }, take: 200 })
    : []

  const sum = (type: string) => categories.filter((row) => row.type === type).reduce((total, row) => total + (row._sum.amount ?? 0), 0)
  const income = sum('Income')
  const refunds = sum('Refund')
  const expenses = sum('Expense')

  const months = new Map<string, { month: string; income: number; expense: number }>()
  for (let index = 0; index < 12; index += 1) {
    const month = dayKey(new Date(yearStart.getFullYear(), yearStart.getMonth() + index, 1)).slice(0, 7)
    months.set(month, { month, income: 0, expense: 0 })
  }
  for (const row of monthly) {
    const entry = months.get(dayKey(row.date).slice(0, 7))
    if (!entry) continue
    if (row.type === 'Income') entry.income += row.amount
    else if (row.type === 'Refund') entry.income -= row.amount
    else entry.expense += row.amount
  }

  const ageing = [
    { label: 'Pas encore échu', amount: 0, count: 0 },
    { label: '1 à 30 jours de retard', amount: 0, count: 0 },
    { label: '31 à 60 jours de retard', amount: 0, count: 0 },
    { label: 'Plus de 60 jours de retard', amount: 0, count: 0 },
  ]
  for (const invoice of openInvoices) {
    const late = invoice.dueDate ? Math.floor((today.getTime() - invoice.dueDate.getTime()) / 86_400_000) : 0
    const bucket = ageing[late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : 3]
    bucket.amount += invoice.totalCents - invoice.paidCents
    bucket.count += 1
  }

  const products = new Map<string, { name: string; quantity: number; total: number }>()
  for (const row of [...lines.map((line) => ({ name: line.name, sum: line._sum })), ...invoiceLines.map((line) => ({ name: line.description, sum: line._sum }))]) {
    const entry = products.get(row.name) ?? { name: row.name, quantity: 0, total: 0 }
    entry.quantity += row.sum.quantity ?? 0
    entry.total += row.sum.totalCents ?? 0
    products.set(row.name, entry)
  }

  const customerTotals = new Map<string, number>()
  for (const row of [...customerInvoices, ...customerTickets]) {
    if (row.customerId) customerTotals.set(row.customerId, (customerTotals.get(row.customerId) ?? 0) + (row._sum.totalCents ?? 0))
  }
  const topCustomers = [...customerTotals].sort((a, b) => b[1] - a[1]).slice(0, 10)
  const names = new Map((await prisma.customer.findMany({ where: { companyId, id: { in: topCustomers.map(([customerId]) => customerId) } }, select: { id: true, name: true } })).map((customer) => [customer.id, customer.name]))

  return {
    period: { from: period.from, to: period.to },
    income: income - refunds,
    refunds,
    expenses,
    stockValue: stockItems.reduce((total, item) => total + (item.stock ?? 0) * item.cost, 0),
    receivables: ageing.reduce((total, bucket) => total + bucket.amount, 0),
    payables: (payables._sum.totalCents ?? 0) - (payables._sum.paidCents ?? 0),
    categories: categories
      .map((row) => ({ type: row.type, category: row.category === 'POS' ? 'Caisse' : row.category, amount: row._sum.amount ?? 0, count: row._count._all }))
      .sort((a, b) => b.amount - a.amount),
    months: [...months.values()],
    ageing,
    topProducts: [...products.values()].sort((a, b) => b.total - a.total).slice(0, 10),
    topCustomers: topCustomers.map(([customerId, total]) => ({ name: names.get(customerId) ?? 'Client', total })),
  }
}
