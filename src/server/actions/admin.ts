'use server'

import { z } from 'zod'
import { currencyCodes, localeCodes } from '~/utils/onboarding'
import { taxRegimeKeys } from '~/utils/tax'
import { invalidateSessionCache, requireAccess } from '../access'
import { action } from '../action'
import { prisma } from '../db'
import { UserError } from '../errors'
import { audit } from '../helpers'
import { id, longText, optionalEmail, optionalUrl, requiredText, shortText } from '../inputs'
import { appBaseUrl, invitationEmail, sendMail } from '../mail'
import { issueResetLink } from '../passwordReset'
import { createToken, hashToken } from '../request'

const email = z.string().trim().toLowerCase().email()

export const updateCompanyProfile = action(
  z.object({
    name: requiredText,
    currency: z.enum(currencyCodes as [string, ...string[]]),
    locale: z.enum(localeCodes as [string, ...string[]]),
    legalName: shortText.optional(),
    logoUrl: optionalUrl,
    address: shortText.optional(),
    phone: shortText.optional(),
    email: optionalEmail,
    taxId: shortText.optional(),
    taxRegime: z.enum(taxRegimeKeys).nullable().default(null),
    website: optionalUrl,
  }),
  async (data) => {
    const access = await requireAccess('company.manage')
    const identity = {
      logoUrl: data.logoUrl ?? null, address: data.address || null, phone: data.phone || null, email: data.email || null, taxId: data.taxId || null,
    }
    await prisma.$transaction(async (tx) => {
      await tx.company.update({
        where: { id: access.company.id },
        data: { ...identity, name: data.name, currency: data.currency, locale: data.locale, legalName: data.legalName || null, website: data.website ?? null, taxRegime: data.taxRegime },
      })
      const documents = { ...identity, legalName: data.legalName || data.name }
      await tx.quoteSettings.upsert({ where: { companyId: access.company.id }, update: documents, create: { companyId: access.company.id, ...documents } })
      await audit(tx, access, 'company.profile_updated', 'Company', access.company.id, { name: data.name })
    })
    invalidateSessionCache()
    return { ok: true }
  },
)

export const updateModule = action(z.object({ moduleKey: shortText, enabled: z.boolean() }), async (data) => {
  const access = await requireAccess(data.enabled ? 'module.enable' : 'module.disable')
  if (data.moduleKey === 'settings' && !data.enabled) throw new UserError('Le module Administration doit rester actif.')
  if (!(await prisma.moduleDefinition.count({ where: { key: data.moduleKey } }))) throw new UserError('Module introuvable.')
  await prisma.$transaction(async (tx) => {
    await tx.companyModule.upsert({
      where: { companyId_moduleId: { companyId: access.company.id, moduleId: data.moduleKey } },
      update: { enabled: data.enabled },
      create: { companyId: access.company.id, moduleId: data.moduleKey, enabled: data.enabled },
    })
    await audit(tx, access, data.enabled ? 'module.enabled' : 'module.disabled', 'CompanyModule', data.moduleKey)
  })
  invalidateSessionCache()
  return { ok: true }
})

const roleInput = z.object({ name: requiredText, description: longText.optional(), permissionKeys: z.array(shortText).min(1, { error: 'Choisis au moins une permission.' }) })

async function permissionIds(keys: string[]) {
  const unique = [...new Set(keys)]
  const permissions = await prisma.permission.findMany({ where: { key: { in: unique } } })
  if (permissions.length !== unique.length) throw new UserError('Une permission est invalide.')
  return permissions.map((permission) => ({ permissionId: permission.id }))
}

async function assertRoleName(companyId: string, name: string, exceptId?: string) {
  if (await prisma.role.count({ where: { companyId, name, ...(exceptId ? { id: { not: exceptId } } : {}) } })) throw new UserError('Un rôle porte déjà ce nom.')
}

async function findCustomRole(companyId: string, roleId: string) {
  const role = await prisma.role.findFirst({ where: { id: roleId, companyId }, include: { _count: { select: { users: true } } } })
  if (!role) throw new UserError('Rôle introuvable.')
  if (role.systemKey) throw new UserError('Les rôles fournis avec l’application ne se modifient pas. Crée un rôle personnalisé.')
  return role
}

export const createRole = action(roleInput, async (data) => {
  const access = await requireAccess('company.manage')
  await assertRoleName(access.company.id, data.name)
  const permissions = await permissionIds(data.permissionKeys)
  await prisma.$transaction(async (tx) => {
    const role = await tx.role.create({ data: { companyId: access.company.id, name: data.name, description: data.description || null, permissions: { create: permissions } } })
    await audit(tx, access, 'role.created', 'Role', role.id, { name: role.name })
  })
  return { ok: true }
})

export const updateRole = action(roleInput.extend({ roleId: id }), async (data) => {
  const access = await requireAccess('company.manage')
  const role = await findCustomRole(access.company.id, data.roleId)
  await assertRoleName(access.company.id, data.name, role.id)
  const permissions = await permissionIds(data.permissionKeys)
  await prisma.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId: role.id } })
    await tx.role.update({ where: { id: role.id }, data: { name: data.name, description: data.description || null, permissions: { create: permissions } } })
    // Les invitations en attente désignent le rôle par son nom.
    await tx.companyInvitation.updateMany({ where: { companyId: access.company.id, roleName: role.name, acceptedAt: null }, data: { roleName: data.name } })
    await audit(tx, access, 'role.updated', 'Role', role.id, { name: data.name })
  })
  invalidateSessionCache()
  return { ok: true }
})

export const deleteRole = action(z.object({ roleId: id }), async (data) => {
  const access = await requireAccess('company.manage')
  const role = await findCustomRole(access.company.id, data.roleId)
  if (role._count.users) throw new UserError('Retire d’abord ce rôle de tous les membres.')
  await prisma.$transaction(async (tx) => {
    await audit(tx, access, 'role.deleted', 'Role', role.id, { name: role.name })
    await tx.role.delete({ where: { id: role.id } })
  })
  invalidateSessionCache()
  return { ok: true }
})

export const createInvitation = action(z.object({ email, roleId: id }), async (data) => {
  const access = await requireAccess('company.manage')
  const { company, user } = access
  const role = await prisma.role.findFirst({ where: { id: data.roleId, companyId: company.id } })
  if (!role) throw new UserError('Rôle introuvable.')
  if (role.systemKey === 'owner' && !user.isOwner) throw new UserError('Seul le propriétaire peut donner ce rôle.')
  if (await prisma.companyMembership.count({ where: { companyId: company.id, status: 'ACTIVE', user: { email: data.email } } })) throw new UserError('Cette personne est déjà membre.')

  const token = createToken()
  await prisma.$transaction(async (tx) => {
    await tx.companyInvitation.deleteMany({ where: { companyId: company.id, email: data.email, acceptedAt: null } })
    const invitation = await tx.companyInvitation.create({
      data: { companyId: company.id, inviterId: user.id, email: data.email, roleName: role.name, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 7 * 86_400_000) },
    })
    await audit(tx, access, 'membership.invitation_created', 'CompanyInvitation', invitation.id, { email: data.email, role: role.name })
  })

  const invitePath = `/invite/${token}`
  const baseUrl = await appBaseUrl()
  const delivery = baseUrl
    ? await sendMail({ to: data.email, ...invitationEmail({ inviteUrl: `${baseUrl}${invitePath}`, companyName: company.name, roleName: role.name, inviterName: user.name }) })
    : null
  // Le jeton n'est stocké que haché : ce lien n'est lisible que maintenant.
  return { invitePath, delivered: Boolean(delivery?.delivered) }
})

export const revokeInvitation = action(z.object({ invitationId: id }), async (data) => {
  const access = await requireAccess('company.manage')
  await prisma.$transaction(async (tx) => {
    const deleted = await tx.companyInvitation.deleteMany({ where: { id: data.invitationId, companyId: access.company.id, acceptedAt: null } })
    if (deleted.count) await audit(tx, access, 'membership.invitation_revoked', 'CompanyInvitation', data.invitationId)
  })
  return { ok: true }
})

async function findMember(companyId: string, membershipId: string) {
  const membership = await prisma.companyMembership.findFirst({ where: { id: membershipId, companyId }, include: { user: true, company: { include: { workspace: true } } } })
  if (!membership) throw new UserError('Membre introuvable.')
  if (membership.company.workspace.ownerId === membership.userId) throw new UserError('Le compte propriétaire ne peut pas être modifié ou retiré.')
  return membership
}

export const updateMembership = action(z.object({ membershipId: id, roleIds: z.array(id).min(1), status: z.enum(['ACTIVE', 'SUSPENDED']) }), async (data) => {
  const access = await requireAccess('company.manage')
  const membership = await findMember(access.company.id, data.membershipId)
  if (membership.userId === access.user.id && data.status !== 'ACTIVE') throw new UserError('Tu ne peux pas suspendre ton propre accès.')
  const roleIds = [...new Set(data.roleIds)]
  const roles = await prisma.role.findMany({ where: { id: { in: roleIds }, companyId: access.company.id } })
  if (roles.length !== roleIds.length) throw new UserError('Un rôle est invalide.')
  if (roles.some((role) => role.systemKey === 'owner') && !access.user.isOwner) throw new UserError('Seul le propriétaire peut donner ce rôle.')
  await prisma.$transaction(async (tx) => {
    await tx.userRole.deleteMany({ where: { membershipId: membership.id } })
    await tx.userRole.createMany({ data: roleIds.map((roleId) => ({ membershipId: membership.id, roleId })) })
    await tx.companyMembership.update({ where: { id: membership.id }, data: { status: data.status } })
    await audit(tx, access, 'membership.updated', 'CompanyMembership', membership.id, { email: membership.user.email, roles: roles.map((role) => role.name), status: data.status })
  })
  invalidateSessionCache()
  return { ok: true }
})

export const removeMembership = action(z.object({ membershipId: id }), async (data) => {
  const access = await requireAccess('company.manage')
  const membership = await findMember(access.company.id, data.membershipId)
  if (membership.userId === access.user.id) throw new UserError('Tu ne peux pas retirer ton propre accès.')
  await prisma.$transaction(async (tx) => {
    await audit(tx, access, 'membership.removed', 'CompanyMembership', membership.id, { email: membership.user.email })
    await tx.companyMembership.delete({ where: { id: membership.id } })
    await tx.session.deleteMany({ where: { userId: membership.userId } })
  })
  invalidateSessionCache()
  return { ok: true }
})

export const createPasswordResetLink = action(z.object({ membershipId: id }), async (data) => {
  const access = await requireAccess('company.manage')
  const membership = await prisma.companyMembership.findFirst({
    where: { id: data.membershipId, companyId: access.company.id, status: 'ACTIVE' },
    include: { user: true, company: { include: { workspace: true } } },
  })
  if (!membership) throw new UserError('Membre actif introuvable.')
  if (membership.company.workspace.ownerId === membership.userId && !access.user.isOwner) throw new UserError('Seul le propriétaire peut réinitialiser son compte.')
  const link = await issueResetLink(membership.user, access.user.id)
  await audit(prisma, access, 'user.password_reset_link_created', 'User', membership.userId, { email: membership.user.email })
  return link
})
