import 'server-only'
import { requireAccess } from '../access'
import { prisma } from '../db'

export async function getCrmData() {
  const { company } = await requireAccess('customer.read', 'prospects')

  const [deals, leads, customers] = await Promise.all([
    prisma.deal.findMany({
      where: { companyId: company.id },
      include: { customer: true },
    }),
    prisma.lead.findMany({
      where: { companyId: company.id },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.customer.findMany({ where: { companyId: company.id } }),
  ])

  return { deals, leads, customers }
}

export async function getCustomersData() {
  const { company } = await requireAccess('customer.read')
  const [customers, invoiceTotals, ticketTotals] = await Promise.all([
    prisma.customer.findMany({ where: { companyId: company.id }, orderBy: { name: 'asc' } }),
    prisma.salesInvoice.groupBy({
      by: ['customerId'],
      where: { companyId: company.id, status: { notIn: ['Draft', 'Cancelled'] }, customerId: { not: null } },
      _sum: { totalCents: true, paidCents: true },
      _count: { _all: true },
    }),
    prisma.posTicket.groupBy({
      by: ['customerId'],
      where: { companyId: company.id, status: 'Completed', customerId: { not: null } },
      _sum: { totalCents: true },
      _count: { _all: true },
    }),
  ])
  const invoices = new Map(invoiceTotals.map((row) => [row.customerId, row]))
  const tickets = new Map(ticketTotals.map((row) => [row.customerId, row]))
  return {
    customers: customers.map((customer) => {
      const invoice = invoices.get(customer.id)
      const ticket = tickets.get(customer.id)
      const invoiced = invoice?._sum.totalCents ?? 0
      const paid = invoice?._sum.paidCents ?? 0
      return {
        ...customer,
        invoiceCount: invoice?._count._all ?? 0,
        ticketCount: ticket?._count._all ?? 0,
        revenue: invoiced + (ticket?._sum.totalCents ?? 0),
        balanceDue: Math.max(0, invoiced - paid),
      }
    }),
  }
}

// Fiche client : tout ce qu'il a acheté et ce qu'il doit encore.
export async function getCustomerDetail(customerId: string) {
  const { company, can } = await requireAccess('customer.read')
  const customer = await prisma.customer.findFirst({ where: { id: customerId, companyId: company.id } })
  if (!customer) return null
  const [invoices, quotes, tickets] = await Promise.all([
    can('invoice.read') ? prisma.salesInvoice.findMany({ where: { customerId }, select: { id: true, number: true, status: true, issueDate: true, dueDate: true, totalCents: true, paidCents: true }, orderBy: { createdAt: 'desc' }, take: 200 }) : [],
    can('invoice.read') ? prisma.quote.findMany({ where: { customerId }, select: { id: true, reference: true, title: true, status: true, issueDate: true, validUntil: true, totalCents: true }, orderBy: { createdAt: 'desc' }, take: 100 }) : [],
    can('pos.read') ? prisma.posTicket.findMany({ where: { customerId }, select: { id: true, reference: true, status: true, createdAt: true, totalCents: true }, orderBy: { createdAt: 'desc' }, take: 200 }) : [],
  ])
  return { customer, invoices, quotes, tickets }
}
