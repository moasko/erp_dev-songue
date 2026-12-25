'use client'

import { useRouter } from 'next/navigation'
import { FileSearch, Search, type LucideIcon } from 'lucide-react'
import * as React from 'react'
import { useCan } from '~/context/CompanyContext'
import { searchData } from '~/server/actions/search'
import { unwrap } from '~/utils/action'
import { isVisible, navigation, quickActions } from './navigation'

type Entry = { key: string; section: string; label: string; detail?: string; href: string; icon: LucideIcon }

const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const router = useRouter()
  const can = useCan()
  const [query, setQuery] = React.useState('')
  const [results, setResults] = React.useState<{ query: string; items: Entry[] }>({ query: '', items: [] })
  const [active, setActive] = React.useState(0)
  const listRef = React.useRef<HTMLDivElement>(null)
  const trimmed = query.trim()

  React.useEffect(() => {
    if (trimmed.length < 2) return
    let current = true
    const timer = setTimeout(async () => {
      const found = await unwrap(searchData({ query: trimmed })).catch(() => [])
      if (current) setResults({ query: trimmed, items: found.map((item) => ({ key: `${item.type}-${item.id}`, section: 'Résultats', label: item.title, detail: `${item.type} · ${item.subtitle}`, href: item.to, icon: FileSearch })) })
    }, 220)
    return () => { current = false; clearTimeout(timer) }
  }, [trimmed])

  const needle = normalize(trimmed)
  const matches = (label: string, keywords = '') => !needle || normalize(`${label} ${keywords}`).includes(needle)
  const entries: Entry[] = [
    ...quickActions.filter((item) => (!item.permission || can(item.permission)) && matches(item.label)).map((item) => ({ key: `a${item.href}`, section: 'Actions', label: item.label, href: item.href, icon: item.icon })),
    ...(trimmed.length >= 2 ? results.items : []),
    ...navigation.flatMap((group) => group.items.flatMap((item) => (item.tabs ?? [item]).map((tab) => ({ ...tab, keywords: `${item.keywords ?? ''} ${tab.keywords ?? ''}`, group: item.tabs ? item.label : group.label }))))
      .filter((item) => isVisible(item, can) && matches(item.label, `${item.keywords ?? ''} ${item.group}`))
      .map((item) => ({ key: `n${item.href}`, section: 'Aller à', label: item.label, detail: item.group, href: item.href, icon: item.icon })),
  ]
  const selected = Math.min(active, entries.length - 1)
  const searching = trimmed.length >= 2 && results.query !== trimmed

  React.useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  function open(entry?: Entry) {
    if (!entry) return
    onClose()
    router.push(entry.href)
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 px-3 pt-[10vh]" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label="Recherche" className="mx-auto max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-surface shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4">
          <Search className="size-4 shrink-0 text-slate-400" />
          <input
            autoFocus
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActive(0) }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') { event.preventDefault(); setActive(Math.min(selected + 1, entries.length - 1)) }
              else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(Math.max(selected - 1, 0)) }
              else if (event.key === 'Enter') { event.preventDefault(); open(entries[selected]) }
              else if (event.key === 'Escape') onClose()
              else if (event.key === 'Tab') event.preventDefault()
            }}
            placeholder="Client, facture, produit, page…"
            aria-label="Rechercher"
            role="combobox"
            aria-expanded
            aria-controls="palette-list"
            aria-activedescendant={entries[selected] ? `palette-${selected}` : undefined}
            className="h-14 w-full bg-transparent text-base outline-none"
          />
        </div>
        <div ref={listRef} id="palette-list" role="listbox" aria-label="Résultats" className="max-h-[55vh] overflow-y-auto p-2">
          {entries.map((entry, index) => (
            <React.Fragment key={entry.key}>
              {entries[index - 1]?.section !== entry.section ? <p className="px-3 pb-1 pt-3 text-xs font-medium text-slate-400">{entry.section}</p> : null}
              <button id={`palette-${index}`} type="button" role="option" aria-selected={index === selected} tabIndex={-1} onMouseMove={() => setActive(index)} onClick={() => open(entry)} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm ${index === selected ? 'bg-slate-100' : ''}`}>
                <entry.icon className="size-4 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1 truncate font-medium text-slate-950">{entry.label}</span>
                {entry.detail ? <span className="max-w-[45%] truncate text-xs text-slate-500">{entry.detail}</span> : null}
              </button>
            </React.Fragment>
          ))}
          {searching ? <p className="px-3 py-3 text-sm text-slate-500">Recherche…</p> : null}
          {!entries.length && !searching ? <p className="px-3 py-8 text-center text-sm text-slate-500">Aucun résultat pour « {trimmed} ».</p> : null}
        </div>
      </div>
    </div>
  )
}
