import 'server-only'
import type { Access } from './access'
import { prisma } from './db'
import { AccessError } from './errors'
import { audit } from './helpers'

// Copie lisible de toutes les données de l'entreprise, pour le propriétaire.
// Aucun mot de passe, aucune session, aucun lien secret n'y figure.
export async function exportCompany(access: Access) {
  if (!access.user.isOwner) throw new AccessError('denied')
  const where = { companyId: access.company.id }
  // Une seule transaction figée : les soldes correspondent aux opérations.
  const data = await prisma.$transaction(async (tx) => ({
    entreprise: await tx.company.findUniqueOrThrow({ where: { id: access.company.id } }),
    reglagesDocuments: await tx.quoteSettings.findMany({ where }),
    numerotation: await tx.documentSequence.findMany({ where }),
    membres: await tx.companyMembership.findMany({ where, select: { id: true, userId: true, status: true, user: { select: { name: true, email: true } }, roles: { select: { role: { select: { name: true } } } } } }),
    roles: await tx.role.findMany({ where, include: { permissions: { select: { permission: { select: { key: true } } } } } }),
    fonctions: await tx.companyModule.findMany({ where }),
    clients: await tx.customer.findMany({ where }),
    prospects: await tx.lead.findMany({ where }),
    affaires: await tx.deal.findMany({ where }),
    commandes: await tx.order.findMany({ where }),
    categories: await tx.category.findMany({ where }),
    articles: await tx.catalogItem.findMany({ where }),
    depots: await tx.warehouse.findMany({ where }),
    mouvementsStock: await tx.stockMovement.findMany({ where }),
    devis: await tx.quote.findMany({ where, include: { lines: true } }),
    factures: await tx.salesInvoice.findMany({ where, include: { lines: true } }),
    fournisseurs: await tx.vendor.findMany({ where }),
    achats: await tx.purchaseInvoice.findMany({ where, include: { lines: true } }),
    comptes: await tx.bankAccount.findMany({ where }),
    operations: await tx.transaction.findMany({ where }),
    paiements: await tx.payment.findMany({ where }),
    caisses: await tx.posRegister.findMany({ where }),
    sessionsCaisse: await tx.posSession.findMany({ where }),
    tickets: await tx.posTicket.findMany({ where, include: { lines: true } }),
    employes: await tx.employee.findMany({ where }),
    conges: await tx.leaveRequest.findMany({ where }),
    presences: await tx.attendance.findMany({ where }),
    salaires: await tx.payrollPayment.findMany({ where }),
    journal: await tx.auditLog.findMany({ where }),
  }), { isolationLevel: 'RepeatableRead', timeout: 45_000, maxWait: 10_000 })
  await audit(prisma, access, 'company.exported', 'Company', access.company.id, {})
  return { application: 'DevSongue', version: 1, date: new Date().toISOString(), ...data }
}
