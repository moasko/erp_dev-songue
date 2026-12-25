'use server'

import { z } from 'zod'
import { requireAccess } from '../access'
import { action } from '../action'
import { prisma } from '../db'
import { UserError } from '../errors'
import { audit, ensureWarehouse } from '../helpers'
import { amount, id, longText, quantity, requiredText, shortText } from '../inputs'

export const createCatalogCategory = action(z.object({
    name: requiredText,
    type: z.enum(['Product', 'Service']),
    color: z.string().default('slate'),
  }), async (data) => {
    const access = await requireAccess('inventory.manage')
    const { company } = access
    if (await prisma.category.count({ where: { companyId: company.id, name: data.name } })) throw new UserError('Une catégorie porte déjà ce nom.')
    return prisma.category.create({ data: { companyId: company.id, name: data.name, type: data.type, color: data.color } })
  })

export const createCatalogItem = action(z.object({
    name: requiredText,
    sku: requiredText,
    type: z.enum(['Product', 'Service']),
    description: longText.optional(),
    supplier: shortText.optional(),
    categoryId: shortText.optional(),
    price: amount,
    wholesalePrice: amount.default(0),
    cost: amount.default(0),
    stock: amount.optional(),
    minStockLevel: amount.optional(),
    imageUrl: shortText.optional(),
    status: z.enum(['Active', 'Draft', 'Archived']).default('Active'),
  }), async (data) => {
    const access = await requireAccess('inventory.manage')
    const { company } = access
    if (data.categoryId) {
      const category = await prisma.category.findFirst({
        where: { id: data.categoryId, companyId: company.id, type: data.type },
      })
      if (!category) throw new UserError('Catégorie invalide pour ce type.')
    }

    const item = await prisma.catalogItem.create({
      data: {
        companyId: company.id,
        name: data.name.trim(),
        sku: data.sku.trim(),
        type: data.type,
        description: data.description?.trim() || null,
        supplier: data.supplier?.trim() || null,
        categoryId: data.categoryId || null,
        price: Math.round(data.price),
        wholesalePrice: Math.round(data.wholesalePrice),
        cost: Math.round(data.cost),
        stock: data.type === 'Product' ? Math.round(data.stock ?? 0) : null,
        minStockLevel: data.type === 'Product' ? Math.round(data.minStockLevel ?? 0) : null,
        imageUrl: data.imageUrl?.trim() || null,
        status: data.status,
      },
      include: { category: true },
    })

    if (item.type === 'Product' && (item.stock ?? 0) > 0) {
      const warehouse = await ensureWarehouse(company.id)
      await prisma.stockMovement.create({
        data: {
          companyId: company.id,
          warehouseId: warehouse.id,
          itemId: item.id,
          type: 'In',
          quantity: item.stock ?? 0,
          reference: `INIT-${item.sku}`,
          reason: 'Stock initial',
          status: 'Completed',
        },
      })
    }

    await audit(prisma, access, 'catalog.created', 'CatalogItem', item.id, { type: item.type, sku: item.sku, status: item.status })

    return item
  })

export const updateCatalogItemStatus = action(z.object({
    itemId: id,
    status: z.enum(['Active', 'Draft', 'Archived']),
  }), async (data) => {
    const access = await requireAccess('inventory.manage')
    const { company } = access
    const item = await prisma.catalogItem.update({
      where: { id: data.itemId, companyId: company.id },
      data: { status: data.status },
      include: { category: true },
    })
    await audit(prisma, access, 'catalog.status_updated', 'CatalogItem', item.id, { status: item.status, sku: item.sku })
    return item
  })

export const updateCatalogItem = action(z.object({ itemId: id, name: requiredText, sku: requiredText,
    type: z.enum(['Product', 'Service']), description: longText.optional(), supplier: shortText.optional(),
    categoryId: shortText.optional(), price: amount, wholesalePrice: amount,
    cost: amount, minStockLevel: amount.optional(),
    imageUrl: shortText.optional(), status: z.enum(['Active', 'Draft', 'Archived']),
  }), async (data) => {
    const access = await requireAccess('inventory.manage')
    const { company } = access
    const existing = await prisma.catalogItem.findFirst({ where: { id: data.itemId, companyId: company.id } })
    if (!existing) throw new UserError('Article introuvable.')
    if (data.categoryId) {
      const category = await prisma.category.findFirst({ where: { id: data.categoryId, companyId: company.id, type: data.type } })
      if (!category) throw new UserError('Catégorie invalide pour ce type.')
    }
    // Le stock ne se modifie pas ici : enregistrer une fiche ouverte depuis
    // longtemps écraserait les ventes faites entre-temps (voir adjustStock).
    const stock = data.type === 'Product' ? existing.stock ?? 0 : null
    return prisma.$transaction(async (tx) => {
      const item = await tx.catalogItem.update({
        where: { id: existing.id },
        data: {
          name: data.name.trim(), sku: data.sku.trim(), type: data.type,
          description: data.description?.trim() || null, supplier: data.type === 'Product' ? data.supplier?.trim() || null : null,
          categoryId: data.categoryId || null, price: Math.round(data.price), wholesalePrice: data.type === 'Product' ? Math.round(data.wholesalePrice) : 0,
          cost: Math.round(data.cost), ...(data.type !== existing.type ? { stock } : {}), minStockLevel: data.type === 'Product' ? Math.round(data.minStockLevel ?? 0) : null,
          imageUrl: data.imageUrl?.trim() || null, status: data.status,
        },
        include: { category: true },
      })
      await audit(tx, access, 'catalog.updated', 'CatalogItem', item.id, { sku: item.sku, price: item.price })
      return item
    })
  })

export const deleteCatalogItem = action(z.object({ itemId: id }), async (data) => {
    const access = await requireAccess('inventory.manage')
    const { company } = access
    const item = await prisma.catalogItem.findFirst({ where: { id: data.itemId, companyId: company.id } })
    if (!item) throw new UserError('Article introuvable.')
    await prisma.$transaction(async (tx) => {
      await audit(tx, access, 'catalog.deleted', 'CatalogItem', item.id, { name: item.name, sku: item.sku })
      await tx.catalogItem.delete({ where: { id: item.id } })
    })
    return { ok: true }
  })

export const restockCatalogItem = action(z.object({
    itemId: id,
    quantity,
    reason: shortText.optional(),
  }), async (data) => {
    const access = await requireAccess('inventory.manage')
    const { company } = access
    const existing = await prisma.catalogItem.findFirst({
      where: { id: data.itemId, companyId: company.id, type: 'Product' },
    })
    if (!existing) throw new UserError('Produit introuvable.')

    const warehouse = await ensureWarehouse(company.id)
    const reference = `RESTOCK-${Date.now().toString().slice(-6)}`
    const item = await prisma.$transaction(async (tx) => {
      const updated = await tx.catalogItem.update({
        where: { id: existing.id },
        data: {
          stock: { increment: data.quantity },
          status: existing.status === 'Archived' ? existing.status : 'Active',
        },
        include: { category: true },
      })
      await tx.stockMovement.create({
        data: {
          companyId: company.id,
          warehouseId: warehouse.id,
          itemId: existing.id,
          type: 'In',
          quantity: data.quantity,
          reference,
          reason: data.reason?.trim() || 'Reapprovisionnement',
          status: 'Completed',
        },
      })
      await audit(tx, access, 'catalog.restocked', 'CatalogItem', existing.id, { quantity: data.quantity, reference, sku: existing.sku })
      return updated
    })

    return item
  })

export const updateCatalogCategory = action(z.object({
    categoryId: id,
    name: requiredText,
    color: z.string().max(20).default('slate'),
  }), async (data) => {
    const access = await requireAccess('inventory.manage')
    const { company } = access
    const duplicate = await prisma.category.findFirst({ where: { companyId: company.id, name: data.name, id: { not: data.categoryId } } })
    if (duplicate) throw new UserError('Une autre catégorie porte déjà ce nom.')
    return prisma.category.update({ where: { id: data.categoryId, companyId: company.id }, data: { name: data.name, color: data.color } })
  })

export const deleteCatalogCategory = action(z.object({ categoryId: id }), async (data) => {
    const access = await requireAccess('inventory.manage')
    const { company } = access
    const category = await prisma.category.findFirst({ where: { id: data.categoryId, companyId: company.id }, include: { _count: { select: { items: true } } } })
    if (!category) throw new UserError('Catégorie introuvable.')
    // Les articles ne sont pas supprimes : ils passent simplement "sans catégorie".
    await prisma.$transaction(async (tx) => {
      await audit(tx, access, 'category.deleted', 'Category', category.id, { name: category.name, items: category._count.items })
      await tx.category.delete({ where: { id: category.id } })
    })
    return { ok: true, detachedItems: category._count.items }
  })

// Inventaire physique : remplace le stock par la quantité comptée et trace l'écart.
export const adjustStock = action(z.object({ itemId: id, countedStock: amount, reason: requiredText }), async (data) => {
  const access = await requireAccess('inventory.manage')
  const { company } = access
  const item = await prisma.catalogItem.findFirst({ where: { id: data.itemId, companyId: company.id, type: 'Product' } })
  if (!item) throw new UserError('Produit introuvable.')
  const counted = Math.round(data.countedStock)
  const difference = counted - (item.stock ?? 0)
  if (!difference) throw new UserError('Le stock compté est identique au stock enregistré.')
  const warehouse = await ensureWarehouse(company.id)
  return prisma.$transaction(async (tx) => {
    const updated = await tx.catalogItem.updateMany({ where: { id: item.id, stock: item.stock }, data: { stock: counted } })
    if (!updated.count) throw new UserError('Le stock vient de changer. Recharge la page et recompte.')
    await tx.stockMovement.create({
      data: { companyId: company.id, warehouseId: warehouse.id, itemId: item.id, type: difference > 0 ? 'In' : 'Out', quantity: Math.abs(difference), reference: `INV-${Date.now().toString().slice(-6)}`, reason: `Inventaire : ${data.reason}` },
    })
    await audit(tx, access, 'catalog.stock_adjusted', 'CatalogItem', item.id, { sku: item.sku, previous: item.stock, counted, reason: data.reason })
    return { stock: counted, difference }
  })
})
