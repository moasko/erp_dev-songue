'use client'

import { Download } from 'lucide-react'
import * as React from 'react'
import { FlowChart } from '~/components/FlowChart'
import { PeriodFilter } from '~/components/PeriodFilter'
import { PageHeader, StatCard, buttonClass } from '~/components/ui'
import { useMoney } from '~/context/CompanyContext'
import type { getReportsData } from '~/server/queries/reports'
import { downloadCsv } from '~/utils/csvExport'

type Data = Awaited<ReturnType<typeof getReportsData>>
type ListRow = { label: string; detail?: string; amount: number }

export function ReportsView({ data }: { data: Data }) {
  const { formatMoney, formatSignedMoney } = useMoney()
  const profit = data.income - data.expenses
  const signed = (value: number) => value < 0 ? formatSignedMoney(-value, '-') : formatMoney(value)
  const rows = (type: string): ListRow[] => data.categories.filter((row) => row.type === type).map((row) => ({ label: row.category, amount: row.amount }))
  const incomeRows = [...rows('Income'), ...(data.refunds ? [{ label: 'Remboursements', amount: -data.refunds }] : [])]

  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader title="Rapports" description="Résultat, créances et meilleures ventes." actions={<button type="button" disabled={!data.categories.length} className={buttonClass.secondary} onClick={() => downloadCsv(`resultat-${data.period.from}-${data.period.to}.csv`, [
        ...incomeRows.map((row) => ({ kind: 'Recette', ...row })), ...rows('Expense').map((row) => ({ kind: 'Dépense', ...row })), { kind: 'Résultat', label: '', amount: profit },
      ], [{ header: 'Type', value: (row) => row.kind }, { header: 'Catégorie', value: (row) => row.label }, { header: 'Montant', value: (row) => row.amount }])}><Download className="size-4" />Exporter</button>} />
      <PeriodFilter from={data.period.from} to={data.period.to} />
      <div className="stat-grid">
        <StatCard title="Recettes" value={signed(data.income)} detail={data.refunds ? `${formatMoney(data.refunds)} remboursés déduits` : undefined} />
        <StatCard title="Dépenses" value={formatMoney(data.expenses)} />
        <StatCard title="Résultat" value={signed(profit)} detail={data.income > 0 ? `${Math.round((profit / data.income) * 100)} % des recettes` : undefined} />
      </div>
      <div className="mb-4 grid items-start gap-4 lg:grid-cols-2">
        <List title="Recettes par catégorie" rows={incomeRows} color="var(--chart-in)" format={signed} empty="Aucune recette sur cette période." />
        <List title="Dépenses par catégorie" rows={rows('Expense')} color="var(--chart-out)" format={signed} empty="Aucune dépense sur cette période." />
        <List title="Articles les plus vendus" rows={data.topProducts.map((row) => ({ label: row.name, detail: `× ${row.quantity}`, amount: row.total }))} color="var(--chart-in)" format={signed} empty="Aucune vente sur cette période." />
        <List title="Meilleurs clients" rows={data.topCustomers.map((row) => ({ label: row.name, amount: row.total }))} color="var(--chart-in)" format={signed} empty="Aucune vente liée à un client." />
      </div>
      <section className="panel mb-4 rounded-xl">
        <h2 className="border-b border-slate-200 px-4 py-2.5 font-semibold text-slate-950">Recettes et dépenses, 12 derniers mois</h2>
        <FlowChart title="Recettes et dépenses par mois" points={data.months.map((row) => {
          const date = new Date(`${row.month}-01T00:00:00`)
          return { key: row.month, income: row.income, expense: row.expense, label: date.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }), short: date.toLocaleDateString('fr-FR', { month: 'short' }) }
        })} />
      </section>
      <h2 className="mb-3 text-lg font-semibold text-slate-950">Situation aujourd’hui</h2>
      <div className="stat-grid">
        <StatCard title="À encaisser" value={formatMoney(data.receivables)} detail="Factures clients ouvertes" />
        <StatCard title="À payer" value={formatMoney(data.payables)} detail="Factures d’achat ouvertes" />
        <StatCard title="Valeur du stock" value={formatMoney(data.stockValue)} detail="Au prix d’achat" />
      </div>
      <List title="Retards de paiement des clients" rows={data.ageing.map((row) => ({ label: row.label, detail: `${row.count} facture${row.count > 1 ? 's' : ''}`, amount: row.amount }))} color="var(--chart-in)" format={signed} empty="" />
    </main>
  )
}

function List({ title, rows, color, format, empty }: { title: string; rows: ListRow[]; color: string; format: (value: number) => string; empty: string }) {
  const max = Math.max(1, ...rows.map((row) => row.amount))
  return (
    <section className="panel rounded-xl p-5">
      <h2 className="mb-4 font-semibold text-slate-950">{title}</h2>
      {rows.length ? <ul className="space-y-3">{rows.map((row) => (
        <li key={row.label}>
          <div className="mb-1 flex justify-between gap-4 text-sm"><span className="min-w-0 truncate text-slate-700">{row.label}{row.detail ? <span className="text-slate-500"> {row.detail}</span> : null}</span><span className="shrink-0 font-semibold tabular-nums text-slate-950">{format(row.amount)}</span></div>
          <div className="h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ background: color, width: `${Math.max(0, row.amount / max) * 100}%` }} /></div>
        </li>
      ))}</ul> : <p className="text-sm text-slate-500">{empty}</p>}
    </section>
  )
}
