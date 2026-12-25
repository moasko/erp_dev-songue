import Link from 'next/link'
import { buttonClass, inputClass } from '~/components/styles'
import { EmptyState, PageHeader } from '~/components/ui'
import { page } from '~/server/page'
import { getAuditLog } from '~/server/queries/settings'
import { auditDetails, auditLabel } from '~/utils/auditLabels'

export const metadata = { title: 'Journal d’activité' }

export default page(async ({ search }) => {
  const query = typeof search.q === 'string' ? search.q.trim().slice(0, 100) : ''
  const log = await getAuditLog({ page: Math.min(100_000, Math.max(1, Math.floor(Number(search.page)) || 1)), query })
  const href = (target: number) => `/audit?${new URLSearchParams({ ...(query ? { q: query } : {}), page: String(target) })}`
  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader title="Journal d’activité" description="Qui a fait quoi, et quand." />
      <form className="mb-4 flex gap-2" role="search"><input name="q" defaultValue={query} placeholder="Facture, suppression, nom, référence…" aria-label="Rechercher dans le journal" className={inputClass} /><button type="submit" className={buttonClass.secondary}>Rechercher</button></form>
      <section className="panel overflow-hidden rounded-xl">
        {log.entries.length ? <ul className="divide-y divide-slate-100">{log.entries.map((entry) => (
          <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3 text-sm">
            <div className="min-w-0"><p className="font-medium text-slate-950">{auditLabel(entry.action)}</p><p className="break-words text-xs text-slate-500">{auditDetails(entry.metadata)}</p></div>
            <p className="text-xs text-slate-500">{entry.actor} · {entry.createdAt.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</p>
          </li>
        ))}</ul> : <EmptyState title={query ? 'Aucun résultat' : 'Aucune activité'} />}
      </section>
      {log.pages > 1 ? <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm text-slate-500">
        {log.page > 1 ? <Link href={href(log.page - 1)} className={buttonClass.secondary}>Plus récent</Link> : <span />}
        Page {log.page} sur {log.pages}
        {log.page < log.pages ? <Link href={href(log.page + 1)} className={buttonClass.secondary}>Plus ancien</Link> : <span />}
      </nav> : null}
    </main>
  )
})
