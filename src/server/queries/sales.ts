import 'server-only'
import { requireAccess } from '../access'
import { prisma } from '../db'

// Identité imprimée sur les documents : la fiche de l'entreprise fait foi, le
// modèle n'apporte que la couleur, les conditions et le pied de page.
async function getDocumentSettings(companyId: string) {
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId }, include: { quoteSettings: true } })
  return {
    legalName: company.legalName || company.name, logoUrl: company.logoUrl, address: company.address, phone: company.phone, email: company.email, taxId: company.taxId,
    footerNote: company.quoteSettings?.footerNote ?? 'Merci pour votre confiance.',
    paymentTerms: company.quoteSettings?.paymentTerms ?? 'Validité 30 jours. Paiement selon accord commercial.',
    accentColor: company.quoteSettings?.accentColor ?? '#ea580c',
  }
}
export type DocumentSettings = Awaited<ReturnType<typeof getDocumentSettings>>

const customerOption = { id: true, name: true } as const
const itemOption = { id: true, name: true, sku: true, price: true, stock: true } as const

export async function getQuoteData() {
  const { company, can } = await requireAccess('invoice.read')
  const [quotes, customers, items, settings] = await Promise.all([
    prisma.quote.findMany({
      where: { companyId: company.id },
      include: {
        customer: true,
        invoices: { where: { status: { not: 'Cancelled' } }, select: { id: true, number: true, status: true } },
        lines: { orderBy: { sortOrder: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.customer.findMany({ where: { companyId: company.id }, select: customerOption, orderBy: { name: 'asc' } }),
    prisma.catalogItem.findMany({
      where: { companyId: company.id, status: 'Active' },
      select: itemOption,
      orderBy: { name: 'asc' },
    }),
    getDocumentSettings(company.id),
  ])

  return { quotes, customers, items, settings, canConfigure: can('company.manage') }
}

export async function getSalesInvoicesData() {
  const { company } = await requireAccess('invoice.read')
  const [invoices, customers, items, accounts, settings, quotes] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: { companyId: company.id },
      include: {
        customer: true,
        quote: { select: { id: true, reference: true } },
        lines: { orderBy: { sortOrder: 'asc' } },
        payments: { include: { account: { select: { id: true, name: true } } }, orderBy: { date: 'desc' } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.customer.findMany({ where: { companyId: company.id }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.catalogItem.findMany({ where: { companyId: company.id, status: 'Active' }, select: itemOption, orderBy: { name: 'asc' } }),
    prisma.bankAccount.findMany({ where: { companyId: company.id, status: 'Active' }, select: { id: true, name: true, type: true }, orderBy: { name: 'asc' } }),
    getDocumentSettings(company.id),
    // Devis encore facturables : ni refuses/expires, ni deja factures.
    prisma.quote.findMany({
      where: { companyId: company.id, status: { in: ['Draft', 'Sent', 'Accepted'] }, invoices: { none: { status: { not: 'Cancelled' } } } },
      select: { id: true, reference: true, title: true, totalCents: true, customer: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
  ])
  return { invoices, customers, items, accounts, settings, quotes }
}
