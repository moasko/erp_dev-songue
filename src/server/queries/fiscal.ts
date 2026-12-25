import 'server-only'
import type { Prisma } from '@prisma/client'
import type { Period } from '~/utils/period'
import { chargesVat, readRegime, vatIncluded } from '~/utils/tax'
import { requireAccess } from '../access'
import { prisma } from '../db'
import { accountMethod } from '../helpers'
import { activity } from './reports'

type Range = { gte: Date; lte: Date }
const issued = { notIn: ['Draft', 'Cancelled'] }
const manualSales = ['Ventes', 'Prestations']

// Chiffre d'affaires TTC : factures à leur date d'émission, tickets de caisse
// nets des remboursements, et ventes saisies à la main sans facture ni ticket.
async function salesOf(companyId: string, date: Range) {
  const manual: Prisma.TransactionWhereInput = { companyId, type: 'Income', category: { in: manualSales }, payments: { none: {} }, posTicket: null, date }
  const [invoices, tickets, refunds, direct] = await Promise.all([
    prisma.salesInvoice.aggregate({ where: { companyId, status: issued, issueDate: date }, _sum: { totalCents: true, taxCents: true }, _count: { _all: true } }),
    prisma.posTicket.groupBy({ by: ['paymentMethod'], where: { companyId, createdAt: date }, _sum: { totalCents: true }, _count: { _all: true } }),
    prisma.posTicket.groupBy({ by: ['paymentMethod'], where: { companyId, status: 'Refunded', refundedAt: date }, _sum: { totalCents: true } }),
    prisma.transaction.groupBy({ by: ['accountId'], where: manual, _sum: { amount: true }, _count: { _all: true } }),
  ])
  const total = (rows: Array<{ _sum: { totalCents: number | null } }>) => rows.reduce((sum, row) => sum + (row._sum.totalCents ?? 0), 0)
  const invoiced = invoices._sum.totalCents ?? 0
  const counter = total(tickets) - total(refunds)
  const manualTotal = direct.reduce((sum, row) => sum + (row._sum.amount ?? 0), 0)
  return { invoiced, invoicedVat: invoices._sum.taxCents ?? 0, invoiceCount: invoices._count._all, counter, ticketCount: tickets.reduce((sum, row) => sum + row._count._all, 0), manual: manualTotal, manualCount: direct.reduce((sum, row) => sum + row._count._all, 0), total: invoiced + counter + manualTotal, tickets, refunds, direct }
}

export async function getFiscalReport(period: Period) {
  const { company } = await requireAccess('finance.read')
  const companyId = company.id
  const date = { gte: period.start, lte: period.end }
  const year = period.end.getFullYear()
  const [details, sales, yearSales, payments, purchases, flows, accounts] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { name: true, legalName: true, taxId: true, address: true, phone: true } }),
    salesOf(companyId, date),
    salesOf(companyId, { gte: new Date(year, 0, 1), lte: period.end }),
    prisma.payment.groupBy({ by: ['method'], where: { companyId, direction: 'In', date }, _sum: { amount: true } }),
    prisma.purchaseInvoice.aggregate({ where: { companyId, status: issued, issueDate: date }, _sum: { totalCents: true, taxCents: true }, _count: { _all: true } }),
    prisma.transaction.groupBy({ by: ['type', 'category'], where: { companyId, ...activity, date }, _sum: { amount: true } }),
    prisma.bankAccount.findMany({ where: { companyId }, select: { id: true, type: true } }),
  ])

  const methods = new Map<string, number>()
  const add = (method: string, amount: number) => methods.set(method, (methods.get(method) ?? 0) + amount)
  const ticketMethods: Record<string, string> = { cash: 'Cash', mobile: 'MobileMoney', card: 'Card' }
  for (const row of payments) add(row.method, row._sum.amount ?? 0)
  for (const row of sales.tickets) add(ticketMethods[row.paymentMethod] ?? 'Cash', row._sum.totalCents ?? 0)
  for (const row of sales.refunds) add(ticketMethods[row.paymentMethod] ?? 'Cash', -(row._sum.totalCents ?? 0))
  const types = new Map(accounts.map((account) => [account.id, account.type]))
  for (const row of sales.direct) add(accountMethod(types.get(row.accountId) ?? 'Cash'), row._sum.amount ?? 0)

  const flow = (type: string) => flows.filter((row) => row.type === type).reduce((sum, row) => sum + (row._sum.amount ?? 0), 0)
  const income = flow('Income') - flow('Refund')
  const expenses = flow('Expense')
  const vat = chargesVat(company.taxRegime)
  // Prix de caisse et ventes saisies : TVA comprise.
  const counterVat = vat ? vatIncluded(sales.counter) : 0
  const manualVat = vat ? vatIncluded(sales.manual) : 0
  const collected = sales.invoicedVat + counterVat + manualVat
  const deductible = purchases._sum.taxCents ?? 0
  return {
    period: { from: period.from, to: period.to },
    company: { name: details.legalName || details.name, taxId: details.taxId, address: details.address, phone: details.phone },
    regime: readRegime(company.taxRegime),
    vat,
    year: { label: year, turnover: yearSales.total },
    sales: [
      { key: 'invoices', label: 'Factures', count: sales.invoiceCount, total: sales.invoiced, vat: sales.invoicedVat },
      { key: 'counter', label: 'Caisse, remboursements déduits', count: sales.ticketCount, total: sales.counter, vat: counterVat },
      { key: 'manual', label: 'Autres ventes saisies', count: sales.manualCount, total: sales.manual, vat: manualVat },
    ],
    turnover: sales.total,
    collected,
    deductible,
    balance: collected - deductible,
    purchases: { total: purchases._sum.totalCents ?? 0, count: purchases._count._all },
    methods: [...methods].map(([method, amount]) => ({ method, amount })).filter((row) => row.amount).sort((a, b) => b.amount - a.amount),
    expenseRows: flows.filter((row) => row.type === 'Expense').map((row) => ({ label: row.category, amount: row._sum.amount ?? 0 })).sort((a, b) => b.amount - a.amount),
    income,
    expenses,
    result: income - expenses,
  }
}
export type FiscalReport = Awaited<ReturnType<typeof getFiscalReport>>
