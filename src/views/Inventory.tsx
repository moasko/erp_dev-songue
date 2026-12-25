'use client'

import { ClipboardCheck, Package, PackageCheck, ShoppingBag } from 'lucide-react'
import Link from 'next/link'
import * as React from 'react'
import { StockAdjustModal } from '~/components/StockAdjustModal'
import { ListToolbar } from '~/components/documents'
import { Badge, EmptyState, PageHeader, StatCard, buttonClass, formatDate } from '~/components/ui'
import { Can, useCan, useMoney } from '~/context/CompanyContext'
import type { getInventoryData } from '~/server/queries/stock'
import { useUrlIntent } from '~/utils/hooks'
import { isLow, isOut, suggestedOrder } from '~/utils/stock'

type Data = Awaited<ReturnType<typeof getInventoryData>>
type Item = Data['items'][number]

export function InventoryView({ data }: { data: Data }) {
  const { formatMoney } = useMoney()
  const canCount = useCan()('inventory.manage')
  const items = data.items.filter((item) => item.status !== 'Archived')
  const alerts = items.filter((item) => isOut(item) || isLow(item)).sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0))
  const [filter, setFilter] = React.useState<'alerts' | 'all'>(alerts.length ? 'alerts' : 'all')
  const [query, setQuery] = React.useState('')
  const [adjusting, setAdjusting] = React.useState<Item | null>(null)
  useUrlIntent({ onQuery: setQuery, onId: (id) => { const item = items.find((entry) => entry.id === id); if (item) { setFilter('all'); setQuery(item.name) } } })
  const needle = query.trim().toLowerCase()
  const visible = (filter === 'alerts' ? alerts : items).filter((item) => !needle || `${item.name} ${item.sku} ${item.supplier ?? ''}`.toLowerCase().includes(needle))
  const out = items.filter(isOut).length

  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader title="Stock" description="Ce qu’il reste et ce qu’il faut racheter." actions={alerts.length ? <Can do="finance.manage"><Link href={`/purchases/invoices?new=1&items=${alerts.slice(0, 50).map((item) => item.id).join(',')}`} className={buttonClass.primary}><ShoppingBag className="size-4" />Enregistrer un réassort</Link></Can> : undefined} />
      <div className="stat-grid">
        <StatCard title="Valeur du stock" value={formatMoney(items.reduce((sum, item) => sum + (item.stock ?? 0) * item.cost, 0))} detail="Au prix d’achat" />
        <StatCard title="À racheter" value={String(alerts.length)} tone={alerts.length ? 'alert' : 'default'} detail={`dont ${out} en rupture`} />
        <StatCard title="Budget de réassort" value={formatMoney(alerts.reduce((sum, item) => sum + suggestedOrder(item) * item.cost, 0))} detail="Pour revenir au niveau conseillé" />
      </div>
      <section className="panel overflow-hidden rounded-xl">
        <ListToolbar filters={[{ key: 'alerts' as const, label: 'À racheter', count: alerts.length }, { key: 'all' as const, label: 'Tout le stock', count: items.length }]} active={filter} onFilter={setFilter} query={query} onQuery={setQuery} placeholder="Produit, code, fournisseur" />
        {visible.length ? <ul className="divide-y divide-slate-100">{visible.map((item) => (
          <li key={item.id} className="flex items-center gap-3 px-3 py-2 sm:px-4">
            <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100 text-slate-400">{item.imageUrl ? <img src={item.imageUrl} alt="" className="size-full object-cover" /> : <Package className="size-4" />}</span>
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-950">{item.name}</span><span className="block truncate text-xs text-slate-500">Alerte à {item.minStockLevel ?? 0}{item.supplier ? ` · ${item.supplier}` : ''}</span></span>
            <span className="shrink-0 text-right">{isOut(item) ? <Badge tone="red">Rupture</Badge> : <span className={`text-sm font-semibold tabular-nums ${isLow(item) ? 'text-amber-700' : 'text-slate-950'}`}>{item.stock} en stock</span>}{suggestedOrder(item) ? <span className="mt-0.5 block text-xs text-slate-500">Racheter {suggestedOrder(item)}</span> : null}</span>
            {canCount ? <button type="button" onClick={() => setAdjusting(item)} className={`${buttonClass.icon} shrink-0`} aria-label={`Compter le stock de ${item.name}`} title="Compter le stock"><ClipboardCheck className="size-4" /></button> : null}
          </li>
        ))}</ul> : <EmptyState icon={PackageCheck} title={needle ? 'Aucun produit trouvé' : filter === 'alerts' ? 'Rien à racheter' : 'Aucun produit en stock'} text={needle ? 'Essaie un autre mot.' : filter === 'alerts' ? 'Tous les produits sont au-dessus de leur seuil.' : 'Ajoute tes produits dans le catalogue.'} />}
      </section>
      {adjusting ? <StockAdjustModal item={{ id: adjusting.id, name: adjusting.name, stock: adjusting.stock ?? 0 }} onClose={() => setAdjusting(null)} /> : null}
    </main>
  )
}

export function StockMovementsView({ data }: { data: Data }) {
  const [query, setQuery] = React.useState('')
  const [filter, setFilter] = React.useState<'all' | 'In' | 'Out'>('all')
  const names = new Map(data.items.map((item) => [item.id, item.name]))
  const needle = query.trim().toLowerCase()
  const visible = data.movements.filter((movement) => (filter === 'all' || movement.type === filter) && (!needle || `${movement.reference} ${names.get(movement.itemId) ?? ''} ${movement.reason ?? ''}`.toLowerCase().includes(needle)))
  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader title="Mouvements de stock" description="Les 300 dernières entrées et sorties, avec leur origine." />
      <section className="panel overflow-hidden rounded-xl">
        <ListToolbar filters={[{ key: 'all' as const, label: 'Tous' }, { key: 'In' as const, label: 'Entrées' }, { key: 'Out' as const, label: 'Sorties' }]} active={filter} onFilter={setFilter} query={query} onQuery={setQuery} placeholder="Produit, référence, motif" />
        {visible.length ? <ul className="divide-y divide-slate-100">{visible.map((movement) => (
          <li key={movement.id} className="flex items-center justify-between gap-3 px-3 py-2 sm:px-4"><span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-950">{names.get(movement.itemId) ?? 'Article supprimé'}</span><span className="block truncate text-xs text-slate-500">{formatDate(movement.date)} · {movement.reason ?? (movement.type === 'In' ? 'Entrée' : 'Sortie')} · {movement.reference}</span></span><span className={`shrink-0 text-sm font-semibold tabular-nums ${movement.type === 'In' ? 'text-emerald-700' : 'text-slate-950'}`}>{movement.type === 'In' ? '+' : '−'}{movement.quantity}</span></li>
        ))}</ul> : <EmptyState icon={Package} title="Aucun mouvement" text="Les ventes, les achats et les comptages apparaissent ici." />}
      </section>
    </main>
  )
}
