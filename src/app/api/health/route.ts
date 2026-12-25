import { prisma } from '~/server/db'

export const dynamic = 'force-dynamic'

// Sonde de déploiement : répond 200 quand la base est joignable.
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`
    return Response.json({ status: 'ok' })
  } catch {
    return Response.json({ status: 'error' }, { status: 503 })
  }
}
