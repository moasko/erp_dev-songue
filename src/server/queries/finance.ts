import 'server-only'
import type { Period } from '~/utils/period'
import { requireAccess } from '../access'
import { prisma } from '../db'

const listLimit = 1000

export async function getFinanceData(period: Period) {
  const { company, can } = await requireAccess('finance.read')
  const where = { companyId: company.id, date: { gte: period.start, lte: period.end } }
  const [accounts, transactions, totals] = await Promise.all([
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
  ])
  const sum = (type: string) => totals.find((row) => row.type === type)?._sum.amount ?? 0
  return {
    canManage: can('finance.manage'),
    period: { from: period.from, to: period.to },
    totals: { income: sum('Income') - sum('Refund'), refunds: sum('Refund'), expense: sum('Expense') },
    truncated: totals.reduce((count, row) => count + row._count._all, 0) > listLimit,
    accounts: accounts.map(({ _count, ...account }) => ({ ...account, used: _count.payments + _count.transactions > 0 })),
    // `editable` : opération saisie à la main, la seule qui se corrige ici.
    transactions: transactions.map(({ _count, posTicket, payroll, ...transaction }) => ({
      ...transaction,
      editable: !_count.payments && !posTicket && !payroll && ['Income', 'Expense'].includes(transaction.type),
    })),
  }
}
