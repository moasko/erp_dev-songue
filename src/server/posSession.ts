import 'server-only'
import { prisma } from './db'
import type { Tx } from './helpers'

// Espèces attendues dans le tiroir : fond de caisse + ventes en espèces de la
// session − remboursements en espèces faits pendant la session. Un ticket
// remboursé reste compté comme vente de sa session d'origine.
export async function sessionCash(session: { id: string; openingBalance: number }, tx: Tx = prisma) {
  const [sales, refunds, all] = await Promise.all([
    tx.posTicket.aggregate({ where: { sessionId: session.id, paymentMethod: 'cash' }, _sum: { totalCents: true } }),
    tx.posTicket.aggregate({ where: { refundSessionId: session.id, paymentMethod: 'cash' }, _sum: { totalCents: true } }),
    tx.posTicket.aggregate({ where: { sessionId: session.id }, _sum: { totalCents: true }, _count: { _all: true } }),
  ])
  const cashSales = sales._sum.totalCents ?? 0
  const cashRefunds = refunds._sum.totalCents ?? 0
  return { cashSales, cashRefunds, expected: session.openingBalance + cashSales - cashRefunds, sales: all._sum.totalCents ?? 0, tickets: all._count._all }
}
