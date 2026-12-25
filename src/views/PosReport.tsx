'use client'

import { Download, ReceiptText } from 'lucide-react'
import { PeriodFilter } from '~/components/PeriodFilter'
import { EmptyState, PageHeader, StatCard, buttonClass } from '~/components/ui'
import { useMoney } from '~/context/CompanyContext'
import type { loadPosReport } from '~/server/actions/pos'
import { downloadCsv } from '~/utils/csvExport'

type Result = Awaited<ReturnType<typeof loadPosReport>>
type Report = Extract<Result, { success: true }>['data']

export function PosReportView({ report, period }: { report: Report; period: { from: string; to: string } }) {
  const { formatMoney } = useMoney()
  const best = Math.max(1, ...report.totals.map((row) => row.amount))
  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader title="Rapport de caisse" description="Encaissements par mode de paiement et remboursements." actions={(
        <button type="button" disabled={!report.transactions.length} className={buttonClass.secondary} onClick={() => downloadCsv(`caisse-${period.from}-${period.to}.csv`, report.transactions, [
          { header: 'Date', value: (row) => new Date(row.date).toLocaleString('fr-FR') }, { header: 'Opération', value: (row) => row.description }, { header: 'Compte', value: (row) => row.account.name },
          { header: 'Montant', value: (row) => row.type === 'Refund' ? -row.amount : row.amount },
        ])}><Download className="size-4" />Exporter</button>
      )} />
      <PeriodFilter from={period.from} to={period.to} />
      <div className="stat-grid">
        <StatCard title="Encaissé net" value={formatMoney(report.totalAmount)} />
        <StatCard title="Ventes" value={formatMoney(report.sales)} detail={`${report.ticketCount} ticket${report.ticketCount > 1 ? 's' : ''}`} />
        <StatCard title="Remboursements" value={formatMoney(report.refunds)} />
        <StatCard title="Panier moyen" value={formatMoney(report.ticketCount ? Math.round(report.sales / report.ticketCount) : 0)} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_1.5fr]">
        <section className="panel rounded-xl p-5">
          <h2 className="mb-4 font-semibold text-slate-950">Par compte</h2>
          {report.totals.length ? <ul className="space-y-4">{report.totals.map((row) => (
            <li key={row.accountName}>
              <div className="mb-1.5 flex justify-between text-sm"><span>{row.accountName}</span><span className="font-semibold tabular-nums">{formatMoney(row.amount)}</span></div>
              <div className="h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-(--chart-in)" style={{ width: `${Math.max(0, row.amount / best) * 100}%` }} /></div>
            </li>
          ))}</ul> : <p className="text-sm text-slate-500">Aucun encaissement sur cette période.</p>}
        </section>
        <section className="panel overflow-hidden rounded-xl">
          <h2 className="border-b border-slate-200 px-4 py-2.5 font-semibold text-slate-950">Opérations</h2>
          {report.transactions.length ? <ul className="max-h-[32rem] divide-y divide-slate-100 overflow-y-auto">{report.transactions.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
              <span className="min-w-0"><span className="block truncate font-medium text-slate-950">{row.description}</span><span className="text-xs text-slate-500">{new Date(row.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · {row.account.name}</span></span>
              <span className="shrink-0 font-semibold tabular-nums">{row.type === 'Refund' ? '−' : ''}{formatMoney(row.amount)}</span>
            </li>
          ))}</ul> : <EmptyState icon={ReceiptText} title="Aucune vente" text="Change de période." />}
        </section>
      </div>
    </main>
  )
}
