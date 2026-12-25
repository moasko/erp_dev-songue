'use server'

import { z } from 'zod'
import { requireAccess } from '../access'
import { action } from '../action'
import { prisma } from '../db'
import { UserError } from '../errors'
import { assertCustomer, audit } from '../helpers'
import { amount, id, longText, optionalEmail, parseDate, requiredText, shortText } from '../inputs'

export const createCrmLead = action(z.object({
  name: requiredText,
  company: shortText.optional(),
  email: optionalEmail,
  phone: shortText.optional(),
  source: shortText.default('Boutique'),
}), async (data) => {
  const access = await requireAccess('customer.create', 'prospects')
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.create({
      data: { companyId: access.company.id, name: data.name, company: data.company || null, email: data.email || null, phone: data.phone || null, source: data.source },
    })
    await audit(tx, access, 'lead.created', 'Lead', lead.id, { name: lead.name })
    return lead
  })
})

// Un prospect gagné devient une fiche client, sans ressaisie.
export const convertCrmLead = action(z.object({ leadId: id }), async (data) => {
  const access = await requireAccess('customer.create', 'prospects')
  const lead = await prisma.lead.findFirst({ where: { id: data.leadId, companyId: access.company.id } })
  if (!lead) throw new UserError('Prospect introuvable.')
  if (lead.status === 'Converted') throw new UserError('Ce prospect est déjà client.')
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.lead.updateMany({ where: { id: lead.id, status: { not: 'Converted' } }, data: { status: 'Converted' } })
    if (!claimed.count) throw new UserError('Ce prospect est déjà client.')
    const customer = await tx.customer.create({
      data: { companyId: access.company.id, name: lead.company || lead.name, email: lead.email, phone: lead.phone, notes: lead.company ? `Contact : ${lead.name}` : null },
    })
    await audit(tx, access, 'lead.converted', 'Lead', lead.id, { name: lead.name, customerId: customer.id })
    return customer
  })
})

export const updateCrmLead = action(z.object({ leadId: id, name: requiredText, company: shortText.optional(),
    email: shortText.optional(), phone: shortText.optional(), source: z.string(),
    status: z.enum(['New', 'Contacted', 'Qualified', 'Lost', 'Converted']),
  }), async (data) => {
    const access = await requireAccess('customer.update', 'prospects')
    const { company } = access
    const lead = await prisma.lead.update({
      where: { id: data.leadId, companyId: company.id },
      data: { name: data.name.trim(), company: data.company?.trim() || null, email: data.email?.trim() || null, phone: data.phone?.trim() || null, source: data.source, status: data.status },
    })
    await audit(prisma, access, 'lead.updated', 'Lead', lead.id, { name: lead.name, status: lead.status })
    return lead
  })

export const deleteCrmLead = action(z.object({ leadId: id }), async (data) => {
    const access = await requireAccess('customer.delete', 'prospects')
    const { company } = access
    const lead = await prisma.lead.findFirst({ where: { id: data.leadId, companyId: company.id } })
    if (!lead) throw new UserError('Prospect introuvable.')
    await prisma.$transaction(async (tx) => {
      await audit(tx, access, 'lead.deleted', 'Lead', lead.id, { name: lead.name })
      await tx.lead.delete({ where: { id: lead.id } })
    })
    return { ok: true }
  })

const dealInput = z.object({
  contactId: id, title: requiredText, value: amount,
  stageId: z.enum(['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost']),
  priority: z.enum(['Low', 'Medium', 'High']), expectedCloseDate: requiredText,
})

export const createCrmDeal = action(dealInput, async (data) => {
    const access = await requireAccess('customer.create', 'prospects')
    const { company } = access
    const customer = await prisma.customer.findFirst({ where: { id: data.contactId, companyId: company.id } })
    if (!customer) throw new UserError('Client introuvable.')
    const deal = await prisma.deal.create({ data: { companyId: company.id, contactId: customer.id, title: data.title.trim(), value: Math.round(data.value), stageId: data.stageId, priority: data.priority, expectedCloseDate: parseDate(data.expectedCloseDate), status: data.stageId === 'won' ? 'Won' : data.stageId === 'lost' ? 'Lost' : 'Open' }, include: { customer: true } })
    await audit(prisma, access, 'deal.created', 'Deal', deal.id)
    return deal
  })

export const updateCrmDeal = action(dealInput.extend({ dealId: id }), async (data) => {
    const access = await requireAccess('customer.update', 'prospects')
    const { company } = access
    await assertCustomer(company.id, data.contactId)
    const deal = await prisma.deal.update({ where: { id: data.dealId, companyId: company.id }, data: { contactId: data.contactId, title: data.title.trim(), value: Math.round(data.value), stageId: data.stageId, priority: data.priority, expectedCloseDate: parseDate(data.expectedCloseDate), status: data.stageId === 'won' ? 'Won' : data.stageId === 'lost' ? 'Lost' : 'Open' }, include: { customer: true } })
    await audit(prisma, access, 'deal.updated', 'Deal', deal.id, { stage: deal.stageId, value: deal.value })
    return deal
  })

export const deleteCrmDeal = action(z.object({ dealId: id }), async (data) => {
    const access = await requireAccess('customer.delete', 'prospects')
    const { company } = access
    const deal = await prisma.deal.findFirst({ where: { id: data.dealId, companyId: company.id } })
    if (!deal) throw new UserError('Opportunité introuvable.')
    await prisma.$transaction(async (tx) => { await audit(tx, access, 'deal.deleted', 'Deal', deal.id, { title: deal.title }); await tx.deal.delete({ where: { id: deal.id } }) })
    return { ok: true }
  })

const customerInput = z.object({
  name: requiredText,
  email: optionalEmail,
  phone: shortText.optional(),
  address: shortText.optional(),
  city: shortText.optional(),
  taxId: shortText.optional(),
  notes: longText.optional(),
})

function customerData(data: z.output<typeof customerInput>) {
  return {
    name: data.name,
    email: data.email || null,
    phone: data.phone || null,
    address: data.address || null,
    city: data.city || null,
    taxId: data.taxId || null,
    notes: data.notes || null,
  }
}

export const createCustomer = action(customerInput, async (data) => {
    const access = await requireAccess('customer.create')
    const { company } = access
    const customer = await prisma.customer.create({ data: { companyId: company.id, ...customerData(data) } })
    await audit(prisma, access, 'customer.created', 'Customer', customer.id, { name: customer.name })
    return customer
  })

export const updateCustomer = action(customerInput.extend({ customerId: id }), async (data) => {
    const access = await requireAccess('customer.update')
    const { company } = access
    const customer = await prisma.customer.update({ where: { id: data.customerId, companyId: company.id }, data: customerData(data) })
    await audit(prisma, access, 'customer.updated', 'Customer', customer.id, { name: customer.name })
    return customer
  })

export const deleteCustomer = action(z.object({ customerId: id }), async (data) => {
    const access = await requireAccess('customer.delete')
    const { company } = access
    const customer = await prisma.customer.findFirst({
      where: { id: data.customerId, companyId: company.id },
      include: { _count: { select: { salesInvoices: true, quotes: true, posTickets: true, deals: true, orders: true } } },
    })
    if (!customer) throw new UserError('Client introuvable.')
    const history = customer._count
    if (history.salesInvoices || history.quotes || history.posTickets || history.deals || history.orders) {
      // Supprimer ferait perdre le lien client sur des documents deja emis
      // (ou les opportunites, supprimees en cascade).
      throw new UserError(`${customer.name} a déjà des documents (factures, devis, tickets ou opportunités) : il ne peut pas être supprimé.`)
    }
    await prisma.$transaction(async (tx) => {
      await audit(tx, access, 'customer.deleted', 'Customer', customer.id, { name: customer.name })
      await tx.customer.delete({ where: { id: customer.id } })
    })
    return { ok: true }
  })
