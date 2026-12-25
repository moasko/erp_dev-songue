'use server'

import { z } from 'zod'
import { requireAccess } from '../access'
import { chargesVat, vatIncluded } from '~/utils/tax'
import { action } from '../action'
import { prisma } from '../db'
import { UserError } from '../errors'
import { assertCustomer, audit, ensureWarehouse, nextDocumentReference, posAccount } from '../helpers'
import { amount, id, maxAmount, parseDate, quantity, requiredText } from '../inputs'
import { sessionCash } from '../posSession'

const paymentMethod = z.enum(['cash', 'mobile', 'card'])

const ticketInclude = {
  lines: true,
  customer: true,
  cashier: { select: { id: true, name: true } },
  transaction: { include: { account: true } },
} as const

function openSession(companyId: string, cashierId: string) {
  return prisma.posSession.findFirst({ where: { companyId, cashierId, status: 'Open' }, orderBy: { openedAt: 'desc' } })
}

export const createPosSale = action(
  z.object({
    customerId: z.string().max(64).optional(),
    paymentMethod,
    discount: amount.default(0),
    cashReceived: amount.optional(),
    lines: z.array(z.object({ itemId: id, quantity })).min(1).max(200),
  }),
  async (data) => {
    const access = await requireAccess('pos.sell')
    const { company, user } = access
    await assertCustomer(company.id, data.customerId)
    const session = await openSession(company.id, user.id)
    if (!session) throw new UserError('Ouvre d’abord la caisse pour encaisser.')

    const requested = new Map<string, number>()
    for (const line of data.lines) requested.set(line.itemId, (requested.get(line.itemId) ?? 0) + line.quantity)
    const items = await prisma.catalogItem.findMany({ where: { companyId: company.id, id: { in: [...requested.keys()] }, status: 'Active' } })
    if (items.length !== requested.size) throw new UserError('Un article du panier est introuvable ou inactif.')

    const lines = items.map((item) => ({ item, quantity: requested.get(item.id)!, total: item.price * requested.get(item.id)! }))
    const subtotal = lines.reduce((sum, line) => sum + line.total, 0)
    const discount = Math.round(data.discount)
    if (subtotal > maxAmount) throw new UserError('Le total du ticket est trop élevé.')
    if (discount > subtotal) throw new UserError('La remise dépasse le total du panier.')
    const total = subtotal - discount
    const cashReceived = data.paymentMethod === 'cash' && data.cashReceived !== undefined ? Math.round(data.cashReceived) : null
    if (cashReceived !== null && cashReceived < total) throw new UserError('Le montant reçu est inférieur au total.')

    const tax = chargesVat(company.taxRegime) ? vatIncluded(total) : 0
    const account = await posAccount(company, data.paymentMethod)
    const warehouse = lines.some((line) => line.item.stock !== null) ? await ensureWarehouse(company.id) : null

    const ticket = await prisma.$transaction(async (tx) => {
      // La session peut avoir été clôturée depuis un autre écran.
      const locked = await tx.posSession.updateMany({ where: { id: session.id, status: 'Open' }, data: { status: 'Open' } })
      if (!locked.count) throw new UserError('La caisse vient d’être clôturée. Rouvre-la pour encaisser.')
      const reference = await nextDocumentReference(tx, company.id, 'pos_ticket')
      for (const { item, quantity: sold } of lines) {
        if (item.stock === null) continue
        // Décrément conditionnel : deux ventes simultanées ne peuvent pas rendre
        // le stock négatif.
        const updated = await tx.catalogItem.updateMany({ where: { id: item.id, stock: { gte: sold } }, data: { stock: { decrement: sold } } })
        if (!updated.count) throw new UserError(`Stock insuffisant pour ${item.name}. Disponible : ${item.stock}.`)
        await tx.stockMovement.create({ data: { companyId: company.id, warehouseId: warehouse!.id, itemId: item.id, type: 'Out', quantity: sold, reference, reason: 'Vente en caisse' } })
      }
      await tx.bankAccount.update({ where: { id: account.id }, data: { balance: { increment: total } } })
      const transaction = await tx.transaction.create({
        data: { companyId: company.id, accountId: account.id, description: `Vente caisse ${reference}`, amount: total, type: 'Income', category: 'POS', reference },
      })
      const created = await tx.posTicket.create({
        data: {
          companyId: company.id, sessionId: session.id, cashierId: user.id, customerId: data.customerId || null,
          transactionId: transaction.id, reference, paymentMethod: data.paymentMethod,
          subtotalCents: subtotal, discountCents: discount, taxCents: tax, totalCents: total, cashReceived,
          lines: { create: lines.map((line) => ({ itemId: line.item.id, sku: line.item.sku, name: line.item.name, quantity: line.quantity, unitPrice: line.item.price, totalCents: line.total })) },
        },
        include: { lines: true, customer: true },
      })
      await audit(tx, access, 'pos.sale_completed', 'PosTicket', created.id, { reference, total, discount, paymentMethod: data.paymentMethod })
      return created
    })

    return {
      reference: ticket.reference,
      customer: ticket.customer?.name ?? 'Client comptoir',
      cashier: user.name,
      subtotal, discount, tax, total, cashReceived,
      change: cashReceived === null ? 0 : cashReceived - total,
      items: ticket.lines.reduce((sum, line) => sum + line.quantity, 0),
      paymentMethod: data.paymentMethod,
      createdAt: ticket.createdAt.toISOString(),
      lines: ticket.lines.map((line) => ({ name: line.name, sku: line.sku, quantity: line.quantity, unitPrice: line.unitPrice, total: line.totalCents })),
    }
  },
)

export const openPosSession = action(z.object({ openingBalance: amount.default(0) }), async (data) => {
  const access = await requireAccess('pos.sell')
  const { company, user } = access
  if (await openSession(company.id, user.id)) throw new UserError('Ta caisse est déjà ouverte.')
  return prisma.$transaction(async (tx) => {
    const register = await tx.posRegister.upsert({
      where: { companyId_name: { companyId: company.id, name: 'Caisse principale' } },
      update: {},
      create: { companyId: company.id, name: 'Caisse principale' },
    })
    const session = await tx.posSession.create({ data: { companyId: company.id, registerId: register.id, cashierId: user.id, openingBalance: Math.round(data.openingBalance) } })
    await audit(tx, access, 'pos.session_opened', 'PosSession', session.id, { openingBalance: session.openingBalance })
    return session
  })
})

export const closePosSession = action(z.object({ closingBalance: amount }), async (data) => {
  const access = await requireAccess('pos.sell')
  const session = await openSession(access.company.id, access.user.id)
  if (!session) throw new UserError('Aucune caisse ouverte.')
  return prisma.$transaction(async (tx) => {
    const locked = await tx.posSession.updateMany({ where: { id: session.id, status: 'Open' }, data: { status: 'Closed', closedAt: new Date() } })
    if (!locked.count) throw new UserError('Cette caisse est déjà clôturée.')
    const { expected } = await sessionCash(session, tx)
    const closingBalance = Math.round(data.closingBalance)
    const closed = await tx.posSession.update({ where: { id: session.id }, data: { closingBalance, expectedBalance: expected } })
    await audit(tx, access, 'pos.session_closed', 'PosSession', session.id, { expected, counted: closingBalance, difference: closingBalance - expected })
    return { ...closed, difference: closingBalance - expected }
  })
})

export const refundPosTicket = action(z.object({ ticketId: id, reason: requiredText }), async (data) => {
  const access = await requireAccess('pos.manage')
  const { company, user } = access
  const ticket = await prisma.posTicket.findFirst({
    where: { id: data.ticketId, companyId: company.id },
    include: { lines: { include: { item: true } }, transaction: true },
  })
  if (!ticket?.transaction) throw new UserError('Ticket introuvable.')
  if (ticket.status !== 'Completed') throw new UserError('Ce ticket est déjà remboursé.')
  const session = await openSession(company.id, user.id)
  if (ticket.paymentMethod === 'cash' && !session) throw new UserError('Ouvre ta caisse pour rendre des espèces au client.')
  const accountId = ticket.transaction.accountId
  const warehouse = await ensureWarehouse(company.id)

  return prisma.$transaction(async (tx) => {
    const locked = await tx.posTicket.updateMany({ where: { id: ticket.id, status: 'Completed', totalCents: ticket.totalCents }, data: { status: 'Refunded' } })
    if (!locked.count) throw new UserError('Ce ticket vient d’être modifié. Recharge la page.')
    for (const line of ticket.lines) {
      if (!line.item || line.item.stock === null) continue
      await tx.catalogItem.update({ where: { id: line.item.id }, data: { stock: { increment: line.quantity } } })
      await tx.stockMovement.create({ data: { companyId: company.id, warehouseId: warehouse.id, itemId: line.item.id, type: 'In', quantity: line.quantity, reference: ticket.reference, reason: 'Retour client (ticket remboursé)' } })
    }
    await tx.bankAccount.update({ where: { id: accountId }, data: { balance: { decrement: ticket.totalCents } } })
    const transaction = await tx.transaction.create({
      data: { companyId: company.id, accountId, description: `Remboursement ${ticket.reference}`, amount: ticket.totalCents, type: 'Refund', category: 'POS', reference: ticket.reference },
    })
    const result = await tx.posTicket.update({
      where: { id: ticket.id },
      data: { refundedAt: new Date(), refundReason: data.reason, refundSessionId: session?.id ?? null, refundTransactionId: transaction.id },
      include: ticketInclude,
    })
    await audit(tx, access, 'pos.ticket_refunded', 'PosTicket', ticket.id, { reference: ticket.reference, total: ticket.totalCents, reason: data.reason })
    return result
  })
})

export const updatePosTicket = action(
  z.object({
    ticketId: id,
    customerId: z.string().max(64).optional(),
    paymentMethod,
    lines: z.array(z.object({ lineId: id, quantity })).min(1),
  }),
  async (data) => {
    const access = await requireAccess('pos.manage')
    const { company } = access
    const ticket = await prisma.posTicket.findFirst({
      where: { id: data.ticketId, companyId: company.id, status: 'Completed' },
      include: { lines: { include: { item: true } }, transaction: true, session: true },
    })
    if (!ticket?.transaction) throw new UserError('Ce ticket ne peut pas être corrigé.')
    const transaction = ticket.transaction
    const quantities = new Map(data.lines.map((line) => [line.lineId, line.quantity]))
    if (quantities.size !== ticket.lines.length || ticket.lines.some((line) => !quantities.has(line.id))) {
      throw new UserError('Toutes les lignes du ticket doivent être conservées.')
    }
    await assertCustomer(company.id, data.customerId)

    const lines = ticket.lines.map((line) => ({ ...line, nextQuantity: quantities.get(line.id)! }))
    const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.nextQuantity, 0)
    if (subtotal > maxAmount) throw new UserError('Le total du ticket est trop élevé.')
    const discount = Math.min(ticket.discountCents, subtotal)
    const total = subtotal - discount
    const changesMoney = total !== ticket.totalCents || data.paymentMethod !== ticket.paymentMethod
    if (changesMoney && ticket.session.status !== 'Open') {
      throw new UserError('La caisse de ce ticket est clôturée : rembourse-le puis refais la vente.')
    }
    const account = await posAccount(company, data.paymentMethod)
    const warehouse = await ensureWarehouse(company.id)

    return prisma.$transaction(async (tx) => {
      const locked = await tx.posTicket.updateMany({ where: { id: ticket.id, status: 'Completed', updatedAt: ticket.updatedAt }, data: { paymentMethod: data.paymentMethod } })
      if (!locked.count) throw new UserError('Ce ticket vient d’être modifié. Recharge la page.')
      for (const line of lines) {
        const extra = line.nextQuantity - line.quantity
        await tx.posTicketLine.update({ where: { id: line.id }, data: { quantity: line.nextQuantity, totalCents: line.unitPrice * line.nextQuantity } })
        if (!line.item || line.item.stock === null || extra === 0) continue
        const changed = await tx.catalogItem.updateMany({
          where: { id: line.item.id, ...(extra > 0 ? { stock: { gte: extra } } : {}) },
          data: { stock: { increment: -extra } },
        })
        if (!changed.count) throw new UserError(`Stock insuffisant pour ${line.name}.`)
        await tx.stockMovement.create({ data: { companyId: company.id, warehouseId: warehouse.id, itemId: line.item.id, type: extra > 0 ? 'Out' : 'In', quantity: Math.abs(extra), reference: ticket.reference, reason: 'Correction de ticket' } })
      }
      await tx.bankAccount.update({ where: { id: transaction.accountId }, data: { balance: { decrement: ticket.totalCents } } })
      await tx.bankAccount.update({ where: { id: account.id }, data: { balance: { increment: total } } })
      await tx.transaction.update({ where: { id: transaction.id }, data: { accountId: account.id, amount: total } })
      const result = await tx.posTicket.update({
        where: { id: ticket.id },
        data: { customerId: data.customerId || null, subtotalCents: subtotal, discountCents: discount, totalCents: total, taxCents: ticket.taxCents ? vatIncluded(total) : 0, ...(changesMoney ? { cashReceived: null } : {}) },
        include: ticketInclude,
      })
      await audit(tx, access, 'pos.ticket_corrected', 'PosTicket', ticket.id, { reference: ticket.reference, previousTotal: ticket.totalCents, total, paymentMethod: data.paymentMethod })
      return result
    })
  },
)

export const loadPosReport = action(z.object({ start: z.string(), end: z.string() }), async (data) => {
  const { company } = await requireAccess('pos.read')
  const start = parseDate(data.start)
  const end = parseDate(data.end)
  if (start > end) throw new UserError('La date de début est après la date de fin.')
  const where = { companyId: company.id, category: 'POS', date: { gte: start, lte: end } }
  // Totaux calculés en SQL sur toute la période : la liste est plafonnée.
  const [transactions, groups, accounts] = await Promise.all([
    prisma.transaction.findMany({ where, include: { account: { select: { name: true } } }, orderBy: { date: 'desc' }, take: 200 }),
    prisma.transaction.groupBy({ by: ['accountId', 'type'], where, _sum: { amount: true }, _count: { _all: true } }),
    prisma.bankAccount.findMany({ where: { companyId: company.id }, select: { id: true, name: true } }),
  ])
  const names = new Map(accounts.map((account) => [account.id, account.name]))
  const totals = new Map<string, number>()
  let sales = 0
  let refunds = 0
  let ticketCount = 0
  for (const group of groups) {
    const value = group._sum.amount ?? 0
    const name = names.get(group.accountId) ?? 'Caisse'
    if (group.type === 'Refund') refunds += value
    else {
      sales += value
      ticketCount += group._count._all
    }
    totals.set(name, (totals.get(name) ?? 0) + (group.type === 'Refund' ? -value : value))
  }
  return { transactions, totals: [...totals].map(([accountName, value]) => ({ accountName, amount: value })), sales, refunds, totalAmount: sales - refunds, ticketCount }
})
