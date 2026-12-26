'use server'

import { after } from 'next/server'
import { z } from 'zod'
import { currencyCodes } from '~/utils/onboarding'
import { getSessionContext, invalidateSessionCache, invalidateSessionToken } from '../access'
import { action, simpleAction } from '../action'
import { getCompanyId } from '../company'
import { prisma } from '../db'
import { UserError } from '../errors'
import { optionalEmail, requiredText, shortText } from '../inputs'
import { mailIsConfigured } from '../mail'
import { hashPassword, verifyPassword } from '../password'
import { issueResetLink, minPasswordLength } from '../passwordReset'
import { isBlocked, recordFailure, recordSuccess, throttle } from '../rateLimit'
import { clearSessionCookie, clientIp, createSessionForUser, hashToken, readSessionToken } from '../request'
import { createDevSongue } from '../setup'
import { verifyTotp } from '../totp'

const password = z.string().max(200)
const newPassword = password.min(minPasswordLength, { error: `Mot de passe de ${minPasswordLength} caractères minimum.` })
  .refine((value) => value.length >= minPasswordLength, { error: `Mot de passe de ${minPasswordLength} caractères minimum.` })
const email = z.string().trim().toLowerCase().email()

async function assertNotBlocked(keys: string[]) {
  for (const key of keys) {
    const { blocked, retryAfterSeconds } = await isBlocked(key)
    if (blocked) throw new UserError(`Trop de tentatives. Réessaie dans ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} min.`)
  }
}

// Même durée de réponse, que l'adresse existe ou non.
const dummyHash = `scrypt:${'0'.repeat(32)}:${'0'.repeat(128)}`

export const login = action(z.object({ email, password: password.min(1), totpCode: z.string().max(20).optional() }), async (data) => {
  const ip = await clientIp()
  const keys = [`login:email:${data.email}`, `login:ip:${ip}`]
  await assertNotBlocked(keys)

  const companyId = await getCompanyId()
  const user = await prisma.user.findUnique({
    where: { email: data.email },
    include: { memberships: { where: { companyId: companyId ?? '', status: 'ACTIVE' }, select: { id: true } } },
  })
  const log = (success: boolean, reason?: string) =>
    prisma.loginEvent.create({ data: { userId: user?.id ?? null, email: data.email, ip, success, reason: reason ?? null } }).catch(() => {})

  const valid = await verifyPassword(data.password, user?.passwordHash || dummyHash)
  if (!user || !valid) {
    await Promise.all(keys.map(recordFailure))
    await log(false, user ? 'password' : 'unknown_user')
    throw new UserError('E-mail ou mot de passe incorrect.')
  }
  if (!user.memberships.length) {
    await log(false, 'no_access')
    throw new UserError('Ce compte n’a pas (ou plus) accès à DevSongue. Contacte l’administrateur.')
  }
  if (user.totpSecret && user.totpEnabledAt) {
    if (!data.totpCode) return { needsTotp: true }
    if (!verifyTotp(user.totpSecret, data.totpCode)) {
      await Promise.all(keys.map(recordFailure))
      await log(false, 'totp')
      throw new UserError('Code de vérification invalide.')
    }
  }

  // Seul le compteur du compte est remis à zéro : sinon un compte valide
  // permettrait d'effacer les échecs de l'adresse IP.
  await recordSuccess(keys[0])
  await createSessionForUser(user.id)
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })
  await prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } })
  await log(true)
  return { needsTotp: false }
})

export const logout = simpleAction(async () => {
  const token = await readSessionToken()
  if (token) {
    await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } })
    invalidateSessionToken(token)
  }
  await clearSessionCookie()
  return { ok: true }
})

// Première installation : crée le propriétaire et l'entreprise DevSongue. Le
// verrou empêche deux installations simultanées.
export const installDevSongue = action(
  z.object({
    name: requiredText,
    email,
    password: newPassword,
    currency: z.enum(currencyCodes as [string, ...string[]]),
    phone: shortText.optional(),
    companyEmail: optionalEmail,
    address: shortText.optional(),
  }),
  async (data) => {
    if (!throttle(`setup:ip:${await clientIp()}`, 10, 15 * 60_000).allowed) throw new UserError('Trop de tentatives. Réessaie plus tard.')
    if (await getCompanyId()) throw new UserError('DevSongue est déjà installée. Connecte-toi.')
    const passwordHash = await hashPassword(data.password)
    const user = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(726001)`
      if (await tx.company.count()) throw new UserError('DevSongue est déjà installée. Connecte-toi.')
      if (await tx.user.count({ where: { email: data.email } })) throw new UserError('Un compte existe déjà avec cet e-mail.')
      const owner = await tx.user.create({ data: { name: data.name, email: data.email, passwordHash, isOwner: true, emailVerifiedAt: new Date() } })
      await createDevSongue(tx, owner.id, { currency: data.currency, phone: data.phone, email: data.companyEmail, address: data.address })
      return owner
    }, { timeout: 60_000 })
    await createSessionForUser(user.id)
    return { ok: true }
  },
)

export const requestPasswordReset = action(z.object({ email }), async (data) => {
  if (!mailIsConfigured()) throw new UserError('L’envoi d’e-mails n’est pas configuré. Demande un lien à l’administrateur de DevSongue.')
  const ip = await clientIp()
  if (!throttle(`forgot:ip:${ip}`, 10, 15 * 60_000).allowed) throw new UserError('Trop de demandes. Réessaie dans quelques minutes.')
  if (throttle(`forgot:email:${data.email}`, 3, 15 * 60_000).allowed) {
    const companyId = await getCompanyId()
    const user = await prisma.user.findFirst({ where: { email: data.email, memberships: { some: { companyId: companyId ?? '', status: 'ACTIVE' } } } })
    // Envoi après la réponse : sa durée ne révèle pas si le compte existe.
    if (user) after(() => issueResetLink(user, null).catch((error) => console.error('Lien de réinitialisation non envoyé :', error)))
  }
  return { ok: true }
})

export const resetPassword = action(z.object({ token: z.string().min(1).max(200), password: newPassword }), async (data) => {
  const key = `reset:ip:${await clientIp()}`
  await assertNotBlocked([key])
  const invalid = 'Ce lien est invalide, expiré ou déjà utilisé.'
  const reset = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(data.token) } })
  if (!reset || reset.usedAt || reset.expiresAt <= new Date()) {
    await recordFailure(key)
    throw new UserError(invalid)
  }
  const passwordHash = await hashPassword(data.password)
  await prisma.$transaction(async (tx) => {
    const used = await tx.passwordResetToken.updateMany({ where: { id: reset.id, usedAt: null }, data: { usedAt: new Date() } })
    if (!used.count) throw new UserError(invalid)
    await tx.user.update({ where: { id: reset.userId }, data: { passwordHash, mustChangePassword: false } })
    await tx.session.deleteMany({ where: { userId: reset.userId } })
  })
  invalidateSessionCache()
  return { ok: true }
})

export const acceptInvitation = action(
  z.object({ token: z.string().min(1).max(200), name: shortText.optional(), password: password.optional() }),
  async (data) => {
    const key = `invite:ip:${await clientIp()}`
    await assertNotBlocked([key])
    const invalid = 'Cette invitation est invalide, expirée ou déjà utilisée.'
    const invitation = await prisma.companyInvitation.findUnique({ where: { tokenHash: hashToken(data.token) } })
    if (!invitation || invitation.acceptedAt || invitation.expiresAt <= new Date() || invitation.companyId !== (await getCompanyId())) {
      await recordFailure(key)
      throw new UserError(invalid)
    }
    const existing = await prisma.user.findUnique({ where: { email: invitation.email } })
    if (existing) {
      // Le lien seul ne suffit pas à rattacher un compte existant.
      const context = await getSessionContext()
      if (context?.user.id !== existing.id && !(data.password && (await verifyPassword(data.password, existing.passwordHash)))) {
        if (data.password) await recordFailure(key)
        throw new UserError('Saisis le mot de passe de ton compte existant pour accepter.')
      }
    } else {
      if (!data.name || data.name.length < 2) throw new UserError('Renseigne ton nom.')
      if (!data.password || data.password.length < minPasswordLength) throw new UserError(`Mot de passe de ${minPasswordLength} caractères minimum.`)
    }
    const passwordHash = existing ? '' : await hashPassword(data.password!)
    const role = await prisma.role.findFirst({ where: { companyId: invitation.companyId, name: invitation.roleName } })
    if (!role) throw new UserError('Le rôle prévu n’existe plus. Demande une nouvelle invitation.')

    await prisma.$transaction(async (tx) => {
      const accepted = await tx.companyInvitation.updateMany({ where: { id: invitation.id, acceptedAt: null }, data: { acceptedAt: new Date() } })
      if (!accepted.count) throw new UserError(invalid)
      const user = existing ?? (await tx.user.create({ data: { name: data.name!, email: invitation.email, passwordHash, emailVerifiedAt: new Date() } }))
      const membership = await tx.companyMembership.upsert({
        where: { userId_companyId: { userId: user.id, companyId: invitation.companyId } },
        update: { status: 'ACTIVE' },
        create: { userId: user.id, companyId: invitation.companyId },
      })
      await tx.userRole.deleteMany({ where: { membershipId: membership.id } })
      await tx.userRole.create({ data: { membershipId: membership.id, roleId: role.id } })
      await tx.auditLog.create({
        data: { companyId: invitation.companyId, actorId: user.id, action: 'membership.invitation_accepted', entity: 'CompanyMembership', entityId: membership.id, metadata: JSON.stringify({ email: invitation.email, role: role.name }) },
      })
    })
    await recordSuccess(key)
    invalidateSessionCache()
    // La double authentification éventuelle se vérifie sur l'écran de connexion.
    return { ok: true }
  },
)
