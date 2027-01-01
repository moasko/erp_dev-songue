import 'server-only'
import type { Period } from '~/utils/period'
import { requireAccess } from '../access'
import { prisma } from '../db'
import { signedAmount } from '../helpers'

const listLimit = 1000

export async function getFinanceData(period: Period) {
  const { company, can } = await requireAccess('finance.read')
  const where = { companyId: company.id, date: { gte: period.start, lte: period.end } }
  const [accounts, transactions, totals, capital, accountFlows] = await Promise.all([
    prisma.bankAccount.findMany({
      where: { companyId: company.id },
      include: { _count: { select: { payments: true, transactions: { where: { type: { not: 'Opening' } } } } } },
      orderBy: [{ status: 'asc' }, { name: 'asc' }],
    }),
    prisma.transaction.findMany({
      where,
      include: { account: { select: { id: true, name: true } }, _count: { select: { payments: true } }, posTicket: { select: { id: true } }, payroll: { select: { id: true } } },
      orderBy: { date: 'desc' },
      take: listLimit,
    }),
    // Totaux en SQL : exacts même quand la liste affichée est plafonnée.
    prisma.transaction.groupBy({ by: ['type'], where, _sum: { amount: true }, _count: { _all: true } }),
    // Un apport remplit la caisse mais n'est pas un gain.
    prisma.transaction.aggregate({ where: { ...where, type: 'Income', category: 'Apport' }, _sum: { amount: true } }),
    prisma.transaction.groupBy({ by: ['accountId', 'type'], where: { companyId: company.id }, _sum: { amount: true } }),
  ])
  const flow = (accountId: string, inflow: boolean) => accountFlows
    .filter((row) => row.accountId === accountId && signedAmount(row.type, 1) > 0 === inflow)
    .reduce((total, row) => total + (row._sum.amount ?? 0), 0)
  const capitalIn = capital._sum.amount ?? 0
  const sum = (type: string) => totals.find((row) => row.type === type)?._sum.amount ?? 0
  return {
    canManage: can('finance.manage'),
    period: { from: period.from, to: period.to },
    totals: { income: sum('Income') - capitalIn - sum('Refund'), capital: capitalIn, refunds: sum('Refund'), expense: sum('Expense') },
    truncated: totals.reduce((count, row) => count + row._count._all, 0) > listLimit,
    accounts: accounts.map(({ _count, ...account }) => ({ ...account, used: _count.payments + _count.transactions > 0, moneyIn: flow(account.id, true), moneyOut: flow(account.id, false) })),
    // `editable` : opération saisie à la main, la seule qui se corrige ici.
    transactions: transactions.map(({ _count, posTicket, payroll, ...transaction }) => ({
      ...transaction,
      editable: !_count.payments && !posTicket && !payroll && ['Income', 'Expense'].includes(transaction.type),
    })),
  }
}
