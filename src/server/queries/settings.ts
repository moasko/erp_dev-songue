import 'server-only'
import { auditActionsMatching } from '~/utils/auditLabels'
import { getSessionContext, requireAccess } from '../access'
import { getCompanyId } from '../company'
import { prisma } from '../db'
import { mailIsConfigured } from '../mail'
import { throttle } from '../rateLimit'
import { clientIp, hashToken, readSessionToken } from '../request'

export async function getAdministration() {
  const { company, user } = await requireAccess('company.manage')
  const [details, memberships, roles, modules, permissions, invitations] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: company.id }, include: { workspace: { select: { ownerId: true } } } }),
    prisma.companyMembership.findMany({ where: { companyId: company.id }, include: { user: true, roles: { include: { role: true } } }, orderBy: { createdAt: 'asc' } }),
    prisma.role.findMany({ where: { companyId: company.id }, include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } }, orderBy: { createdAt: 'asc' } }),
    prisma.companyModule.findMany({ where: { companyId: company.id }, include: { module: true }, orderBy: { moduleId: 'asc' } }),
    prisma.permission.findMany({ orderBy: { key: 'asc' } }),
    prisma.companyInvitation.findMany({ where: { companyId: company.id, acceptedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } }),
  ])
  return {
    currentUserId: user.id,
    isOwner: user.isOwner,
    mailConfigured: mailIsConfigured(),
    company: {
      name: details.name, currency: details.currency ?? 'XOF', locale: details.locale ?? 'fr', legalName: details.legalName ?? '', logoUrl: details.logoUrl ?? '',
      address: details.address ?? '', phone: details.phone ?? '', email: details.email ?? '', taxId: details.taxId ?? '', website: details.website ?? '', taxRegime: details.taxRegime ?? '',
    },
    users: memberships.map((membership) => ({
      id: membership.id, userId: membership.userId, isOwner: details.workspace.ownerId === membership.userId,
      name: membership.user.name, email: membership.user.email, status: membership.status,
      roles: membership.roles.map((entry) => entry.role.name), roleIds: membership.roles.map((entry) => entry.roleId),
      lastLoginAt: membership.user.lastLoginAt, twoFactor: Boolean(membership.user.totpEnabledAt),
    })),
    roles: roles.map((role) => ({ id: role.id, name: role.name, description: role.description ?? '', systemKey: role.systemKey, users: role._count.users, permissions: role.permissions.map((entry) => entry.permission.key) })),
    modules: modules.map((entry) => ({ key: entry.moduleId, name: entry.module.name, enabled: entry.enabled })),
    permissions: permissions.map((permission) => ({ key: permission.key, moduleKey: permission.moduleKey })),
    invitations: invitations.map((invitation) => ({ id: invitation.id, email: invitation.email, roleName: invitation.roleName, expiresAt: invitation.expiresAt })),
  }
}

export async function getAccount() {
  const { user } = await requireAccess()
  const token = await readSessionToken()
  const [record, sessions] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true, email: true, totpEnabledAt: true, lastLoginAt: true } }),
    prisma.session.findMany({ where: { userId: user.id, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } }),
  ])
  const currentHash = token ? hashToken(token) : null
  return {
    name: record.name, email: record.email, totpEnabled: Boolean(record.totpEnabledAt), lastLoginAt: record.lastLoginAt,
    sessions: sessions.map((session) => ({ id: session.id, createdAt: session.createdAt, ip: session.ip, userAgent: session.userAgent, current: session.tokenHash === currentHash })),
  }
}

export async function getAuditLog(params: { page: number; query: string }) {
  const { company } = await requireAccess('audit.read')
  const pageSize = 50
  const { subjects, verbs } = auditActionsMatching(params.query)
  const match = { contains: params.query, mode: 'insensitive' as const }
  const where = { companyId: company.id, ...(params.query ? { OR: [{ action: match }, { metadata: match }, { actor: { name: match } }, ...subjects.map((key) => ({ action: { startsWith: `${key}.` } })), ...verbs.map((key) => ({ action: { endsWith: `.${key}` } }))] } : {}) }
  const [entries, total] = await Promise.all([
    prisma.auditLog.findMany({ where, include: { actor: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, skip: (params.page - 1) * pageSize, take: pageSize }),
    prisma.auditLog.count({ where }),
  ])
  return { entries: entries.map((entry) => ({ id: entry.id, action: entry.action, actor: entry.actor?.name ?? 'Système', metadata: entry.metadata, createdAt: entry.createdAt })), total, page: params.page, pages: Math.max(1, Math.ceil(total / pageSize)), query: params.query }
}

export async function getInvitationInfo(token: string) {
  if (!throttle(`invite-info:ip:${await clientIp()}`, 30, 5 * 60_000).allowed) return null
  const invitation = await prisma.companyInvitation.findUnique({ where: { tokenHash: hashToken(token) }, include: { inviter: { select: { name: true } } } })
  if (!invitation || invitation.acceptedAt || invitation.expiresAt <= new Date() || invitation.companyId !== (await getCompanyId())) return null
  const existing = await prisma.user.findUnique({ where: { email: invitation.email }, select: { id: true } })
  const context = await getSessionContext()
  return { email: invitation.email, roleName: invitation.roleName, inviterName: invitation.inviter.name, hasAccount: Boolean(existing), signedIn: Boolean(existing && context?.user.id === existing.id) }
}

export async function isResetTokenValid(token: string) {
  if (!throttle(`reset-info:ip:${await clientIp()}`, 30, 5 * 60_000).allowed) return false
  const reset = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) } })
  return Boolean(reset && !reset.usedAt && reset.expiresAt > new Date())
}
