'use client'

import * as React from 'react'
import { useMoney } from '~/context/CompanyContext'

export type FlowPoint = { key: string; label: string; short: string; income: number; expense: number }

function niceStep(range: number) {
  const raw = Math.max(1, range / 4)
  const power = 10 ** Math.floor(Math.log10(raw))
  return ([1, 2, 5, 10].find((factor) => factor * power >= raw) ?? 10) * power
}

const compact = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 })

// Recettes et dépenses côte à côte, sur un seul axe. Les recettes d'un jour
// peuvent être négatives quand les remboursements dépassent les ventes.
export function FlowChart({ points, title }: { points: FlowPoint[]; title: string }) {
  const { formatMoney } = useMoney()
  const [active, setActive] = React.useState<number | null>(null)
  const max = Math.max(0, ...points.flatMap((point) => [point.income, point.expense]))
  const min = Math.min(0, ...points.map((point) => point.income))
  if (!max && !min) return <p className="px-5 py-12 text-center text-sm text-slate-500">Aucun mouvement sur cette période.</p>

  const step = niceStep(max - min)
  const top = Math.ceil(max / step) * step
  const bottom = Math.floor(min / step) * step
  const span = top - bottom || 1
  const ticks = Array.from({ length: Math.round(span / step) + 1 }, (_, index) => bottom + index * step)
  const at = (value: number) => ((value - bottom) / span) * 100
  const bar = (value: number, color: string) => (
    <span className={`absolute w-full ${value < 0 ? 'rounded-b' : 'rounded-t'}`} style={{ background: color, bottom: `${at(Math.min(0, value))}%`, height: `${(Math.abs(value) / span) * 100}%` }} />
  )
  const shown = active === null ? null : points[active]
  const labelEvery = Math.ceil(points.length / 6)

  return (
    <figure className="p-5">
      <figcaption className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600">
        <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-(--chart-in)" />Recettes</span>
        <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-(--chart-out)" />Dépenses</span>
        <span className="min-h-4 tabular-nums sm:ml-auto" aria-live="polite">
          {shown ? <><b className="font-semibold text-slate-950">{shown.label}</b> : +{formatMoney(shown.income)} / −{formatMoney(shown.expense)}</> : null}
        </span>
      </figcaption>
      <div className="flex gap-3">
        <div className="relative h-48 w-10 shrink-0 text-right text-xs tabular-nums text-slate-500" aria-hidden>
          {ticks.map((tick) => <span key={tick} className="absolute right-0 translate-y-1/2" style={{ bottom: `${at(tick)}%` }}>{compact.format(tick)}</span>)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-48" onMouseLeave={() => setActive(null)}>
            {ticks.map((tick) => <span key={tick} aria-hidden className={`absolute inset-x-0 border-t ${tick === 0 ? 'border-slate-300' : 'border-slate-100'}`} style={{ bottom: `${at(tick)}%` }} />)}
            <div className="absolute inset-0 flex">
              {points.map((point, index) => (
                <button key={point.key} type="button" onMouseEnter={() => setActive(index)} onFocus={() => setActive(index)} onBlur={() => setActive(null)} onClick={() => setActive(index)} aria-label={`${point.label} : recettes ${formatMoney(point.income)}, dépenses ${formatMoney(point.expense)}`} className={`relative flex h-full flex-1 justify-center gap-0.5 px-px ${active === index ? 'bg-slate-500/10' : ''}`}>
                  <span className="relative h-full w-full max-w-3.5">{bar(point.income, 'var(--chart-in)')}</span>
                  <span className="relative h-full w-full max-w-3.5">{bar(point.expense, 'var(--chart-out)')}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="mt-2 flex text-xs text-slate-500" aria-hidden>
            {points.map((point, index) => <span key={point.key} className="w-0 flex-1 overflow-visible whitespace-nowrap text-center">{index % labelEvery === 0 ? <span className="inline-block -translate-x-0">{point.short}</span> : null}</span>)}
          </div>
        </div>
      </div>
      <details className="mt-3 text-xs text-slate-500">
        <summary>Voir les chiffres</summary>
        <div className="mt-2 max-h-56 overflow-auto">
          <table className="w-full text-left"><caption className="sr-only">{title}</caption>
            <thead><tr><th className="py-1 font-medium">Période</th><th className="py-1 text-right font-medium">Recettes</th><th className="py-1 text-right font-medium">Dépenses</th></tr></thead>
            <tbody>{points.map((point) => <tr key={point.key} className="border-t border-slate-100"><td className="py-1">{point.label}</td><td className="py-1 text-right">{formatMoney(point.income)}</td><td className="py-1 text-right">{formatMoney(point.expense)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}
