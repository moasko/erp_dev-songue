import 'server-only'
import { requireAccess } from '../access'
import { prisma } from '../db'

export async function getCatalogData() {
  const { company } = await requireAccess('inventory.read')

  const [items, categories, vendors] = await Promise.all([
    prisma.catalogItem.findMany({
      where: { companyId: company.id },
      include: { category: true },
      orderBy: { name: 'asc' },
    }),
    prisma.category.findMany({ where: { companyId: company.id }, orderBy: { name: 'asc' } }),
    prisma.vendor.findMany({ where: { companyId: company.id }, select: { name: true }, orderBy: { name: 'asc' } }),
  ])

  return { items, categories, vendors: vendors.map((vendor) => vendor.name) }
}

export async function getInventoryData() {
  const { company } = await requireAccess('inventory.read')

  const [movements, items] = await Promise.all([
    prisma.stockMovement.findMany({
      where: { companyId: company.id },
      orderBy: { date: 'desc' },
      take: 300,
    }),
    prisma.catalogItem.findMany({
      where: { companyId: company.id, type: 'Product' },
      orderBy: { name: 'asc' },
    }),
  ])

  return { movements, items }
}
