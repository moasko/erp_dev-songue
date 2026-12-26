import 'server-only'
import { cache } from 'react'
import { getCompanyId } from './company'
import { prisma } from './db'
import { AccessError, UserError } from './errors'
import { throttle } from './rateLimit'
import { clientIp, hashToken, readSessionToken } from './request'

export type SessionCompany = {
  id: string
  name: string
  logoUrl: string | null
  currency: string
  locale: string
  taxRegime: string | null
  legalName: string | null
  address: string | null
  phone: string | null
  taxId: string | null
  enabledModules: string[]
}

export type SessionContext = {
  sessionId: string
  expiresAt: Date
  // isOwner : propriétaire de DevSongue, qui a tous les droits.
  user: { id: string; name: string; email: string; isOwner: boolean }
  company: SessionCompany | null
  roles: string[]
  permissions: string[]
}

// Cache de session en mémoire du processus : évite de recharger rôles et
// permissions à chaque requête. Toute modification de droits le vide.
// Avec plusieurs copies de l'application (Vercel), chacune a son cache : un accès
// retiré doit y expirer vite.
const ttlMs = process.env.VERCEL ? 5_000 : 30_000
const maxEntries = 5000
const store = ((globalThis as any).erpSessionCache ??= new Map()) as Map<string, { context: SessionContext; cachedAt: number }>

export function invalidateSessionCache() {
  store.clear()
}

export function invalidateSessionToken(token: string) {
  store.delete(hashToken(token))
}

async function loadSessionContext(tokenHash: string): Promise<SessionContext | null> {
  const companyId = await getCompanyId()
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      expiresAt: true,
      user: {
        select: {
          id: true, name: true, email: true,
          memberships: {
            where: { status: 'ACTIVE', companyId: companyId ?? '' },
            select: {
              company: {
                select: {
                  id: true, name: true, logoUrl: true, currency: true, locale: true, taxRegime: true, legalName: true, address: true, phone: true, taxId: true,
                  workspace: { select: { ownerId: true } },
                  modules: { where: { enabled: true }, select: { moduleId: true } },
                },
              },
              roles: { select: { role: { select: { name: true, permissions: { select: { permission: { select: { key: true } } } } } } } },
            },
          },
        },
      },
    },
  })
  if (!session) return null
  const membership = session.user.memberships[0]
  return {
    sessionId: session.id,
    expiresAt: session.expiresAt,
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      isOwner: membership?.company.workspace.ownerId === session.user.id,
    },
    company: membership
      ? {
          id: membership.company.id,
          name: membership.company.name,
          logoUrl: membership.company.logoUrl,
          currency: membership.company.currency || 'XOF',
          locale: membership.company.locale || 'fr',
          taxRegime: membership.company.taxRegime,
          legalName: membership.company.legalName,
          address: membership.company.address,
          phone: membership.company.phone,
          taxId: membership.company.taxId,
          enabledModules: membership.company.modules.map((module) => module.moduleId),
        }
      : null,
    roles: membership?.roles.map((entry) => entry.role.name) ?? [],
    permissions: Array.from(new Set(membership?.roles.flatMap((entry) => entry.role.permissions.map((item) => item.permission.key)) ?? [])),
  }
}

export const getSessionContext = cache(async (): Promise<SessionContext | null> => {
  const token = await readSessionToken()
  if (!token) return null

  const flood = throttle(`flood:ip:${await clientIp()}`, 900, 60_000)
  if (!flood.allowed) throw new UserError('Trop de requêtes. Réessaie dans un instant.')

  const tokenHash = hashToken(token)
  const now = Date.now()
  const cached = store.get(tokenHash)
  if (cached && now - cached.cachedAt < ttlMs && cached.context.expiresAt.getTime() > now) return cached.context
  store.delete(tokenHash)

  const context = await loadSessionContext(tokenHash)
  if (!context) return null
  if (context.expiresAt.getTime() <= now) {
    await prisma.session.deleteMany({ where: { id: context.sessionId } })
    return null
  }
  if (store.size >= maxEntries) store.clear()
  store.set(tokenHash, { context, cachedAt: now })
  return context
})

const modulePrefixes: Record<string, string> = {
  customer: 'crm', invoice: 'sales', pos: 'pos', inventory: 'inventory', finance: 'finance', audit: 'finance', employee: 'hr',
}

function moduleOf(permission: string) {
  return modulePrefixes[permission.split('.')[0]] ?? null
}

// module : fonction facultative exigée en plus (prospects, attendance).
export async function requireAccess(permission?: string, module?: string) {
  const context = await getSessionContext()
  if (!context?.company) throw new AccessError('unauthenticated')
  const { user, company } = context
  const permissions = new Set(context.permissions)
  const moduleEnabled = (key: string) => {
    const moduleKey = moduleOf(key)
    return !moduleKey || company.enabledModules.includes(moduleKey)
  }
  const can = (key: string) => moduleEnabled(key) && (user.isOwner || permissions.has(key))
  if (module && !company.enabledModules.includes(module)) throw new AccessError('module_disabled')
  if (permission) {
    if (!moduleEnabled(permission)) throw new AccessError('module_disabled')
    if (!can(permission)) throw new AccessError('denied')
  }
  return { user, company, can }
}

export type Access = Awaited<ReturnType<typeof requireAccess>>
