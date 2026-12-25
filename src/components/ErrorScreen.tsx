'use client'

import { useRouter } from 'next/navigation'
import { startTransition } from 'react'

export function ErrorScreen({ reset }: { reset: () => void }) {
  const router = useRouter()
  return (
    <main className="mx-auto max-w-lg px-4 py-20 text-center">
      <h1 className="text-xl font-semibold text-slate-950">Cette page n’a pas pu s’afficher</h1>
      <p className="mt-2 text-sm text-slate-500">Vérifie ta connexion puis réessaie. Si le problème continue, préviens l’administrateur.</p>
      <button type="button" onClick={() => startTransition(() => { router.refresh(); reset() })} className="mt-4 inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover">Réessayer</button>
    </main>
  )
}
