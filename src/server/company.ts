import 'server-only'
import { prisma } from './db'

export const companyName = 'DevSongue'

// Cette application ne sert qu'une entreprise : DevSongue. Les tables gardent une
// colonne companyId (structure d'origine), toujours remplie avec cet identifiant.
const cache = globalThis as unknown as { erpCompanyId?: string }

export async function getCompanyId(): Promise<string | null> {
  if (cache.erpCompanyId) return cache.erpCompanyId
  const slug = process.env.COMPANY_SLUG?.trim()
  const company = slug
    ? await prisma.company.findUnique({ where: { slug }, select: { id: true } })
    : await prisma.company.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } })
  if (company) cache.erpCompanyId = company.id
  return company?.id ?? null
}

export async function isInstalled() {
  return (await getCompanyId()) !== null
}
