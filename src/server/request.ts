import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { cookies, headers } from 'next/headers'
import { prisma } from './db'

export const sessionCookieName = 'erp_session'
export const sessionDurationMs = 1000 * 60 * 60 * 24 * 7

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function createToken() {
  return randomBytes(32).toString('base64url')
}

// Chaque proxy de confiance ajoute une adresse à droite de X-Forwarded-For ; ce
// qui est plus à gauche est fourni par le client et peut être falsifié. On lit
// donc la n-ième valeur en partant de la droite (1 = un reverse proxy, 2 = avec
// Cloudflare devant).
export async function clientIp() {
  const forwarded = (await headers()).get('x-forwarded-for')
  if (!forwarded) return 'unknown'
  const chain = forwarded.split(',').map((part) => part.trim()).filter(Boolean)
  const proxies = Math.max(1, Number(process.env.TRUSTED_PROXY_COUNT ?? '1') || 1)
  return chain[Math.max(0, chain.length - proxies)] ?? 'unknown'
}

export async function readSessionToken() {
  return (await cookies()).get(sessionCookieName)?.value ?? null
}

export async function createSessionForUser(userId: string) {
  const token = createToken()
  const expiresAt = new Date(Date.now() + sessionDurationMs)
  await prisma.session.create({
    data: { userId, tokenHash: hashToken(token), expiresAt, ip: await clientIp(), userAgent: (await headers()).get('user-agent') },
  })
  ;(await cookies()).set(sessionCookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    // Un ERP servi en http sur un réseau local doit pouvoir garder sa session.
    secure: process.env.NODE_ENV === 'production' && !process.env.APP_BASE_URL?.trim().startsWith('http://'),
    path: '/',
    expires: expiresAt,
  })
}

export async function clearSessionCookie() {
  ;(await cookies()).delete(sessionCookieName)
}
