'use server'

import { z } from 'zod'
import { invalidateSessionCache, requireAccess } from '../access'
import { action, simpleAction } from '../action'
import { prisma } from '../db'
import { AccessError, UserError } from '../errors'
import { id, requiredText } from '../inputs'
import { hashPassword, verifyPassword } from '../password'
import { minPasswordLength } from '../passwordReset'
import { isBlocked, recordFailure, recordSuccess } from '../rateLimit'
import { hashToken, readSessionToken } from '../request'
import { generateTotpSecret, totpUri, verifyTotp } from '../totp'

async function requireUser() {
  const { user } = await requireAccess()
  const record = await prisma.user.findUnique({ where: { id: user.id } })
  if (!record) throw new AccessError('unauthenticated')
  return record
}

async function otherSessions(userId: string) {
  const token = await readSessionToken()
  return { userId, ...(token ? { tokenHash: { not: hashToken(token) } } : {}) }
}

// Une session volée ne doit pas permettre de deviner le mot de passe ou un code.
async function guarded(userId: string, check: () => boolean | Promise<boolean>, message: string) {
  const key = `account:${userId}`
  if ((await isBlocked(key)).blocked) throw new UserError('Trop de tentatives. Réessaie dans quelques minutes.')
  if (!(await check())) {
    await recordFailure(key)
    throw new UserError(message)
  }
  await recordSuccess(key)
}

export const updateMyName = action(z.object({ name: requiredText }), async (data) => {
  const user = await requireUser()
  await prisma.user.update({ where: { id: user.id }, data: { name: data.name } })
  invalidateSessionCache()
  return { ok: true }
})

export const changePassword = action(z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().max(200) }), async (data) => {
  const user = await requireUser()
  if (data.newPassword.length < minPasswordLength) throw new UserError(`Mot de passe de ${minPasswordLength} caractères minimum.`)
  await guarded(user.id, () => verifyPassword(data.currentPassword, user.passwordHash), 'Mot de passe actuel incorrect.')
  const passwordHash = await hashPassword(data.newPassword)
  const others = await otherSessions(user.id)
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } }),
    prisma.session.deleteMany({ where: others }),
  ])
  invalidateSessionCache()
  return { ok: true }
})

export const revokeSession = action(z.object({ sessionId: id }), async (data) => {
  const user = await requireUser()
  await prisma.session.deleteMany({ where: { id: data.sessionId, userId: user.id } })
  invalidateSessionCache()
  return { ok: true }
})

export const revokeOtherSessions = simpleAction(async () => {
  const user = await requireUser()
  await prisma.session.deleteMany({ where: await otherSessions(user.id) })
  invalidateSessionCache()
  return { ok: true }
})

export const startTotpSetup = simpleAction(async () => {
  const user = await requireUser()
  if (user.totpEnabledAt) throw new UserError('La double authentification est déjà active.')
  const secret = generateTotpSecret()
  await prisma.user.update({ where: { id: user.id }, data: { totpSecret: secret } })
  return { secret, uri: totpUri(secret, user.email) }
})

export const confirmTotpSetup = action(z.object({ code: z.string().min(1).max(20) }), async (data) => {
  const user = await requireUser()
  if (!user.totpSecret || user.totpEnabledAt) throw new UserError('Aucune configuration en cours.')
  const secret = user.totpSecret
  await guarded(user.id, () => verifyTotp(secret, data.code), 'Code invalide. Vérifie l’heure de ton téléphone et réessaie.')
  await prisma.user.update({ where: { id: user.id }, data: { totpEnabledAt: new Date() } })
  return { ok: true }
})

export const disableTotp = action(z.object({ code: z.string().min(1).max(20) }), async (data) => {
  const user = await requireUser()
  if (!user.totpSecret || !user.totpEnabledAt) throw new UserError('La double authentification n’est pas active.')
  const secret = user.totpSecret
  await guarded(user.id, () => verifyTotp(secret, data.code), 'Code invalide.')
  await prisma.user.update({ where: { id: user.id }, data: { totpSecret: null, totpEnabledAt: null } })
  return { ok: true }
})
