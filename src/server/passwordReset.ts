import 'server-only'
import { prisma } from './db'
import { appBaseUrl, passwordResetEmail, sendMail } from './mail'
import { createToken, hashToken } from './request'

export const minPasswordLength = 10
const resetMinutes = 30

// Un seul lien valable à la fois par compte.
export async function issueResetLink(user: { id: string; name: string; email: string }, createdBy: string | null) {
  const token = createToken()
  await prisma.$transaction([
    prisma.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } }),
    prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + resetMinutes * 60_000), createdBy } }),
  ])
  const resetPath = `/reset/${token}`
  const baseUrl = await appBaseUrl()
  const delivery = baseUrl
    ? await sendMail({ to: user.email, ...passwordResetEmail({ resetUrl: `${baseUrl}${resetPath}`, name: user.name, expiresInMinutes: resetMinutes }) })
    : null
  return { resetPath, expiresInMinutes: resetMinutes, delivered: Boolean(delivery?.delivered) }
}
