import 'server-only'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { AccessError } from './errors'

type Params = Record<string, string | string[] | undefined>
type PageProps = { params: Promise<Params>; searchParams: Promise<Params> }

// Garde commune aux pages : session expirée → connexion ; droit manquant →
// message clair à la place de l'écran, sans casser le menu.
export function page(render: (props: { params: Params; search: Params }) => Promise<ReactNode>) {
  return async function Page({ params, searchParams }: PageProps) {
    try {
      return await render({ params: await params, search: await searchParams })
    } catch (error) {
      if (!(error instanceof AccessError)) throw error
      if (error.code === 'unauthenticated') redirect('/login')
      return (
        <main className="mx-auto max-w-lg px-4 py-20 text-center">
          <h1 className="text-xl font-semibold text-slate-950">{error.code === 'denied' ? 'Accès réservé' : 'Fonction éteinte'}</h1>
          <p className="mt-2 text-sm text-slate-500">
            {error.code === 'denied' ? 'Ton rôle ne donne pas accès à cette page. Demande à l’administrateur si tu en as besoin.' : 'Un administrateur peut la rallumer dans Paramètres > Fonctions.'}
          </p>
          <Link href="/dashboard" className="mt-6 inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover">Retour à l’accueil</Link>
        </main>
      )
    }
  }
}
