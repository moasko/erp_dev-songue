import 'server-only'
import { companyName } from './company'
import type { Tx } from './helpers'

const modules: Array<{ key: string; name: string; category: string; permissions: string[]; optional?: boolean }> = [
  { key: 'crm', name: 'Clients', category: 'Ventes', permissions: ['customer.create', 'customer.read', 'customer.update', 'customer.delete'] },
  { key: 'sales', name: 'Devis et factures', category: 'Ventes', permissions: ['invoice.create', 'invoice.read', 'invoice.update', 'invoice.delete'] },
  { key: 'pos', name: 'Caisse', category: 'Ventes', permissions: ['pos.read', 'pos.sell', 'pos.manage'] },
  { key: 'inventory', name: 'Catalogue et stock', category: 'Opérations', permissions: ['inventory.read', 'inventory.manage'] },
  { key: 'finance', name: 'Finance et achats', category: 'Finance', permissions: ['finance.read', 'finance.manage', 'audit.read'] },
  { key: 'hr', name: 'Équipe', category: 'Personnel', permissions: ['employee.create', 'employee.read', 'employee.update', 'employee.delete'] },
  { key: 'settings', name: 'Administration', category: 'Général', permissions: ['company.read', 'company.manage', 'module.enable', 'module.disable'] },
  // Facultatifs : à activer dans les paramètres si l'équipe grandit.
  { key: 'prospects', name: 'Prospects et opportunités', category: 'Facultatif', permissions: [], optional: true },
  { key: 'attendance', name: 'Présences et congés', category: 'Facultatif', permissions: [], optional: true },
]

const roles: Array<{ key: string; name: string; description: string; allows: (key: string) => boolean }> = [
  { key: 'owner', name: 'Propriétaire', description: 'Contrôle total de l’application.', allows: () => true },
  { key: 'admin', name: 'Administrateur', description: 'Gestion des modules, des membres et des opérations.', allows: () => true },
  { key: 'accountant', name: 'Comptable', description: 'Finance, achats, factures et rapports.', allows: (key) => /^(invoice|finance|audit)\./.test(key) || ['pos.read', 'customer.read'].includes(key) },
  { key: 'cashier', name: 'Caissier', description: 'Ventes en caisse et consultation des tickets.', allows: (key) => ['pos.read', 'pos.sell', 'customer.read', 'customer.create'].includes(key) },
  { key: 'readonly', name: 'Lecture seule', description: 'Consultation sans modification.', allows: (key) => key.endsWith('.read') },
]

// Crée DevSongue, ses modules, ses rôles et une première caisse.
export async function createDevSongue(tx: Tx, ownerId: string, input: { currency: string; phone?: string; email?: string; address?: string }) {
  for (const { permissions, optional: _, ...definition } of modules) {
    await tx.moduleDefinition.upsert({ where: { key: definition.key }, update: definition, create: definition })
    for (const key of permissions) {
      await tx.permission.upsert({ where: { key }, update: { moduleKey: definition.key }, create: { key, moduleKey: definition.key } })
    }
  }
  const permissions = await tx.permission.findMany()
  const workspace = await tx.workspace.create({ data: { ownerId, name: companyName, slug: 'devsongue' } })
  const company = await tx.company.create({
    data: {
      workspaceId: workspace.id, name: companyName, legalName: companyName, slug: 'devsongue', currency: input.currency, locale: 'fr',
      phone: input.phone || null, email: input.email || null, address: input.address || null,
      modules: { create: modules.map((module) => ({ moduleId: module.key, enabled: !module.optional })) },
      quoteSettings: {
        create: {
          legalName: companyName, phone: input.phone || null, email: input.email || null, address: input.address || null,
          accentColor: '#ea580c', paymentTerms: 'Validité 30 jours. Paiement selon accord commercial.',
        },
      },
      bankAccounts: { create: { name: 'Caisse boutique', type: 'Cash', posKey: 'cash', currency: input.currency } },
    },
  })
  for (const role of roles) {
    const created = await tx.role.create({
      data: {
        companyId: company.id, name: role.name, description: role.description, systemKey: role.key,
        permissions: { create: permissions.filter((permission) => role.allows(permission.key)).map((permission) => ({ permissionId: permission.id })) },
      },
    })
    if (role.key === 'owner') {
      await tx.companyMembership.create({ data: { userId: ownerId, companyId: company.id, roles: { create: { roleId: created.id } } } })
    }
  }
  return company
}
