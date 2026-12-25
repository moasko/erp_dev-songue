import Link from 'next/link'

export const metadata = { title: 'Page introuvable' }

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-4 text-center">
      <div>
        <h1 className="text-2xl font-semibold text-slate-950">Page introuvable</h1>
        <p className="mt-2 text-sm text-slate-500">L’adresse est incorrecte ou la page a été déplacée.</p>
        <Link href="/dashboard" className="mt-6 inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover">Retour à l’accueil</Link>
      </div>
    </main>
  )
}
