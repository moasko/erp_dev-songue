'use client'

import * as React from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

// État local initialisé par le serveur, réaligné quand le serveur renvoie de
// nouvelles données (router.refresh()).
export function useServerState<T>(value: T) {
  const [state, setState] = React.useState(value)
  const [previous, setPrevious] = React.useState(value)
  if (previous !== value) {
    setPrevious(value)
    setState(value)
  }
  return [state, setState] as const
}

// Liens directs : ?new=1 ouvre le formulaire, ?id=… une fiche, ?q=… une recherche.
// L'adresse est nettoyée ensuite pour qu'un rechargement ne rouvre pas tout.
export function useUrlIntent(handlers: { onNew?: (params: URLSearchParams) => void; onId?: (id: string) => void; onQuery?: (query: string) => void }) {
  const params = useSearchParams()
  const pathname = usePathname()
  const ref = React.useRef(handlers)
  ref.current = handlers
  React.useEffect(() => {
    const [isNew, id, query] = [params.get('new'), params.get('id'), params.get('q')]
    if (!isNew && !id && !query) return
    if (isNew) ref.current.onNew?.(new URLSearchParams(params))
    if (id) ref.current.onId?.(id)
    if (query) ref.current.onQuery?.(query)
    window.history.replaceState(null, '', pathname)
  }, [params, pathname])
}
