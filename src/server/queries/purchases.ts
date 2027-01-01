import 'server-only'
import { requireAccess } from '../access'
import { prisma } from '../db'

// Dépenses, commandes et prochaine échéance calculées depuis les factures d'achat.
export async function getVendorData() {
  const { company } = await requireAccess('finance.read')
  const [vendors, totals] = await Promise.all([
    prisma.vendor.findMany({ where: { companyId: company.id }, orderBy: { name: 'asc' } }),
    prisma.purchaseInvoice.groupBy({
      by: ['vendorId'],
      where: { companyId: company.id, vendorId: { not: null }, status: { notIn: ['Draft', 'Cancelled'] } },
      _sum: { totalCents: true, paidCents: true },
      _count: { _all: true },
      _max: { issueDate: true },
    }),
  ])
  const byVendor = new Map(totals.map((row) => [row.vendorId, row]))
  return {
    vendors: vendors.map((vendor) => {
      const row = byVendor.get(vendor.id)
      const purchased = row?._sum.totalCents ?? 0
      return {
        id: vendor.id, name: vendor.name, category: vendor.category, owner: vendor.owner, city: vendor.city, email: vendor.email, phone: vendor.phone,
        contract: vendor.contract, paymentTerms: vendor.paymentTerms, risk: vendor.risk, status: vendor.status,
        purchased, due: purchased - (row?._sum.paidCents ?? 0), invoiceCount: row?._count._all ?? 0, lastPurchase: row?._max.issueDate ?? null,
      }
    }),
  }
}

export async function getPurchasesData() {
  const { company } = await requireAccess('finance.read')
  const [vendors, accounts, invoices, products] = await Promise.all([
    prisma.vendor.findMany({ where: { companyId: company.id }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.bankAccount.findMany({ where: { companyId: company.id, status: 'Active' }, select: { id: true, name: true, type: true, balance: true }, orderBy: { name: 'asc' } }),
    prisma.purchaseInvoice.findMany({
      where: { companyId: company.id },
      include: {
        vendor: { select: { name: true } },
        lines: { orderBy: { sortOrder: 'asc' } },
        payments: { include: { account: { select: { id: true, name: true } } }, orderBy: { date: 'desc' } },
      },
      orderBy: { issueDate: 'desc' },
      take: 1000,
    }),
    prisma.catalogItem.findMany({ where: { companyId: company.id, type: 'Product', status: { not: 'Archived' } }, select: { id: true, name: true, cost: true, stock: true, minStockLevel: true, supplier: true }, orderBy: { name: 'asc' } }),
  ])
  return { vendors, accounts, products, invoices: invoices.map(({ vendor, ...invoice }) => ({ ...invoice, vendorName: vendor?.name ?? invoice.vendorName })) }
}
