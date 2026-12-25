import 'server-only'
import { requireAccess } from '../access'
import { prisma } from '../db'
import { sessionCash } from '../posSession'

export async function getPosData() {
  const { company, user, can } = await requireAccess('pos.read')

  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)

  const [items, categories, customers, tickets, todayAgg, currentSession] = await Promise.all([
    prisma.catalogItem.findMany({
      where: { companyId: company.id, status: 'Active' },
      include: { category: true },
      orderBy: { name: 'asc' },
    }),
    prisma.category.findMany({ where: { companyId: company.id }, orderBy: { name: 'asc' } }),
    prisma.customer.findMany({ where: { companyId: company.id }, orderBy: { createdAt: 'desc' } }),
    prisma.posTicket.findMany({
      where: { companyId: company.id },
      include: { lines: true, customer: true, cashier: { select: { id: true, name: true } }, transaction: { include: { account: true } } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    }),
    // Total du jour en SQL : la liste `tickets` est tronquee a 50 et ne peut
    // pas servir de base a un total fiable.
    prisma.posTicket.aggregate({
      where: { companyId: company.id, status: 'Completed', createdAt: { gte: todayStart } },
      _sum: { totalCents: true },
      _count: { _all: true },
    }),
    prisma.posSession.findFirst({ where: { companyId: company.id, cashierId: user.id, status: 'Open' }, include: { register: true }, orderBy: { openedAt: 'desc' } }),
  ])

  const cash = currentSession ? await sessionCash(currentSession) : null

  return {
    canManage: can('pos.manage'),
    canSell: can('pos.sell'),
    items,
    categories,
    customers,
    tickets: tickets.map((ticket) => ({ ...ticket, date: ticket.createdAt, amount: ticket.totalCents, description: ticket.customer?.name ?? 'Client comptoir', account: ticket.transaction?.account ?? null })),
    currentSession: currentSession && cash ? { ...currentSession, ...cash } : null,
    today: { total: todayAgg._sum.totalCents ?? 0, count: todayAgg._count._all },
  }
}
