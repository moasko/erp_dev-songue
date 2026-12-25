'use client'

import { usePathname, useRouter } from 'next/navigation'
import * as React from 'react'
import { dayKey } from '~/utils/period'

function presets() {
  const now = new Date()
  const [year, month, date] = [now.getFullYear(), now.getMonth(), now.getDate()]
  const today = dayKey(now)
  return [
    { label: 'Aujourd’hui', from: today, to: today },
    { label: 'Cette semaine', from: dayKey(new Date(year, month, date - ((now.getDay() + 6) % 7))), to: today },
    { label: 'Ce mois', from: dayKey(new Date(year, month, 1)), to: today },
    { label: 'Mois dernier', from: dayKey(new Date(year, month - 1, 1)), to: dayKey(new Date(year, month, 0)) },
    { label: 'Cette année', from: dayKey(new Date(year, 0, 1)), to: today },
  ]
}

// La période vit dans l'adresse : elle se partage et survit au rechargement.
export function PeriodFilter({ from, to }: { from: string; to: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const [pending, startTransition] = React.useTransition()
  const go = (start: string, end: string) => { if (start && end) startTransition(() => router.push(`${pathname}?from=${start}&to=${end}`, { scroll: false })) }
  const field = 'h-9 rounded-lg border border-slate-200 bg-surface px-2 text-sm text-slate-700'

  return (
    <div className={`mb-4 flex flex-wrap items-center gap-2 ${pending ? 'opacity-60' : ''}`} aria-busy={pending}>
      <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-surface p-1">
        {presets().map((preset) => {
          const active = preset.from === from && preset.to === to
          return <button key={preset.label} type="button" aria-pressed={active} onClick={() => go(preset.from, preset.to)} className={`h-8 rounded-md px-3 text-sm font-medium ${active ? 'bg-primary-soft text-primary-ink' : 'text-slate-600 hover:bg-slate-100'}`}>{preset.label}</button>
        })}
      </div>
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <input type="date" aria-label="Du" value={from} max={to} onChange={(event) => go(event.target.value, to)} className={field} />
        au
        <input type="date" aria-label="Au" value={to} min={from} onChange={(event) => go(from, event.target.value)} className={field} />
      </div>
    </div>
  )
}
