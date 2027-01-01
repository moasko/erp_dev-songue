import { requireAccess } from '~/server/access'
import { AccessError, UserError } from '~/server/errors'
import { exportCompany } from '~/server/export'
import { throttle } from '~/server/rateLimit'
import { dayKey } from '~/utils/period'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const plain = (message: string, status: number) => new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })

export async function GET(request: Request) {
  // Seul un clic dans l'application lance la copie, pas un lien d'un autre site.
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin' && site !== 'none') return plain('Accès refusé.', 403)
  try {
    const access = await requireAccess()
    if (access.user.isOwner && !throttle(`export:${access.user.id}`, 10, 10 * 60_000).allowed) return plain('Trop de copies demandées. Réessaie dans dix minutes.', 429)
    const body = new TextEncoder().encode(JSON.stringify(await exportCompany(access)))
    const size = 256 * 1024
    let offset = 0
    // Envoi par morceaux : Vercel limite la taille d'une réponse d'un seul bloc.
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset >= body.length) return controller.close()
        controller.enqueue(body.subarray(offset, offset += size))
      },
    })
    return new Response(stream, { headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="devsongue-copie-${dayKey(new Date())}.json"`,
      'Cache-Control': 'no-store',
    } })
  } catch (error) {
    if (error instanceof AccessError) return plain('Seul le propriétaire connecté peut télécharger cette copie.', 403)
    if (error instanceof UserError) return plain(error.message, 429)
    console.error('Copie des données impossible :', error)
    return plain('La copie a échoué. Réessaie dans un instant.', 500)
  }
}
