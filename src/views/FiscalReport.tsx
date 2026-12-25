'use client'

import { Download, Printer } from 'lucide-react'
import Link from 'next/link'
import * as React from 'react'
import { PeriodFilter } from '~/components/PeriodFilter'
import { methodLabels } from '~/components/documents'
import { PageHeader, buttonClass, formatDate } from '~/components/ui'
import { useCan, useMoney } from '~/context/CompanyContext'
import type { FiscalReport } from '~/server/queries/fiscal'
import { downloadCsv } from '~/utils/csvExport'
import { printArea } from '~/utils/print'
import { taxRegimeKeys, taxRegimes, vatRate } from '~/utils/tax'

// Les régimes réels déclarent la TVA au plus tard le 15 du mois suivant.
function vatDeadline(to: string) {
  const [year, month] = to.split('-').map(Number)
  return new Date(year, month, 15).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
}

export function FiscalReportView({ data }: { data: FiscalReport }) {
  const { formatMoney, formatSignedMoney } = useMoney()
  const canConfigure = useCan()('company.manage')
  const signed = (value: number) => value < 0 ? formatSignedMoney(-value, '-') : formatMoney(value)
  const regime = data.regime ? taxRegimes[data.regime] : null
  const { turnover } = data.year
  const expected = taxRegimeKeys.find((key) => taxRegimes[key].max === null || turnover <= taxRegimes[key].max!)!
  const over = Boolean(regime?.max && turnover > regime.max)
  const collectedCash = data.methods.reduce((sum, row) => sum + row.amount, 0)

  function exportCsv() {
    const rows: Array<[string, string, number]> = [
      ...data.sales.map((row): [string, string, number] => ['Chiffre d’affaires TTC', row.label, row.total]), ['Chiffre d’affaires TTC', 'Total', data.turnover],
      ...(data.vat ? [['TVA', 'Collectée', data.collected], ['TVA', 'Récupérable sur achats', data.deductible], ['TVA', data.balance < 0 ? 'Crédit à reporter' : 'À payer', data.balance]] as Array<[string, string, number]> : []),
      ...data.methods.map((row): [string, string, number] => ['Encaissements', methodLabels[row.method] ?? row.method, row.amount]),
      ...data.expenseRows.map((row): [string, string, number] => ['Dépenses', row.label, row.amount]), ['Résultat', 'Recettes', data.income], ['Résultat', 'Dépenses', data.expenses], ['Résultat', 'Résultat', data.result],
    ]
    downloadCsv(`rapport-fiscal-${data.period.from}-${data.period.to}.csv`, rows, [{ header: 'Rubrique', value: (row) => row[0] }, { header: 'Ligne', value: (row) => row[1] }, { header: 'Montant FCFA', value: (row) => row[2] }])
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-4 sm:px-6">
      <PageHeader title="Rapport fiscal Côte d’Ivoire" description="Les chiffres à avoir sous la main pour tes déclarations à la DGI." actions={<>
        <button type="button" onClick={exportCsv} className={buttonClass.secondary}><Download className="size-4" />Exporter</button>
        <button type="button" onClick={() => printArea('.quote-print-area')} className={buttonClass.primary}><Printer className="size-4" />Imprimer / PDF</button>
      </>} />
      <PeriodFilter from={data.period.from} to={data.period.to} />
      {!regime ? <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-700">Ton régime fiscal n’est pas renseigné : le rapport n’affiche donc pas de TVA. {canConfigure ? <Link href="/settings?tab=company" className="font-semibold underline">Choisir le régime</Link> : 'Demande à l’administrateur de le choisir.'}</p> : null}
      {over ? <p className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">Le chiffre d’affaires {data.year.label} dépasse la limite du régime {regime!.label}. Le régime {taxRegimes[expected].label} semble s’appliquer : parles-en à ton comptable.</p> : null}

      <article className="quote-print-area rounded-xl border border-slate-200 p-4 text-sm sm:p-6">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div><h2 className="text-lg font-semibold">{data.company.name}</h2><p className="text-xs text-slate-500">{[data.company.address, data.company.phone].filter(Boolean).join(' · ')}</p><p className="text-xs text-slate-500">NCC / RCCM : {data.company.taxId || 'non renseigné'}</p></div>
          <div className="sm:text-right"><p className="font-semibold">Du {formatDate(`${data.period.from}T00:00:00`)} au {formatDate(`${data.period.to}T00:00:00`)}</p><p className="text-xs text-slate-500">{regime ? `Régime : ${regime.label}` : 'Régime non renseigné'}</p></div>
        </header>

        <Table title="1. Chiffre d’affaires" head={data.vat ? ['Hors taxe', 'TVA', 'TTC'] : ['Montant']} rows={data.sales.filter((row) => row.count || row.total).map((row) => ({ label: `${row.label} (${row.count})`, values: data.vat ? [row.total - row.vat, row.vat, row.total] : [row.total] }))} total={{ label: 'Total', values: data.vat ? [data.turnover - data.collected, data.collected, data.turnover] : [data.turnover] }} format={signed} />

        {data.vat ? <>
          <Table title={`2. TVA à ${vatRate} %`} head={['Montant']} rows={[{ label: 'TVA collectée sur les ventes', values: [data.collected] }, { label: 'TVA récupérable sur les achats', values: [0 - data.deductible] }]} total={{ label: data.balance < 0 ? 'Crédit de TVA à reporter' : 'TVA à payer', values: [Math.abs(data.balance)] }} format={signed} />
          <p className="mt-1.5 text-xs text-slate-500">Déclaration et paiement sur e-impots au plus tard le {vatDeadline(data.period.to)}, pour un rapport mensuel. Les prix de caisse et les ventes saisies à la main sont considérés TVA comprise. L’achat doit être justifié par une facture normalisée (FNE) pour récupérer la TVA.</p>
        </> : null}

        <div className="grid gap-x-8 sm:grid-cols-2 print:grid-cols-2">
          <Table title={`${data.vat ? 3 : 2}. Argent encaissé`} head={['Montant']} rows={data.methods.map((row) => ({ label: methodLabels[row.method] ?? row.method, values: [row.amount] }))} total={{ label: 'Total encaissé', values: [collectedCash] }} format={signed} />
          <Table title={`${data.vat ? 4 : 3}. Dépenses payées`} head={['Montant']} rows={data.expenseRows.map((row) => ({ label: row.label, values: [row.amount] }))} total={{ label: 'Total des dépenses', values: [data.expenses] }} format={signed} />
        </div>

        <Table title={`${data.vat ? 5 : 4}. Résultat de la période`} head={['Montant']} rows={[{ label: 'Recettes encaissées, hors apports', values: [data.income] }, { label: 'Dépenses payées', values: [0 - data.expenses] }]} total={{ label: data.result < 0 ? 'Perte' : 'Bénéfice', values: [data.result] }} format={signed} />

        <section className="mt-5">
          <h3 className="font-semibold">{data.vat ? 6 : 5}. Seuils {data.year.label}</h3>
          <p className="mt-1 text-slate-600">Chiffre d’affaires depuis janvier : <strong>{formatMoney(turnover)}</strong>. À ce niveau, le régime habituel est : {taxRegimes[expected].label}, {taxRegimes[expected].range}.</p>
          {regime?.max ? <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${Math.round((turnover / regime.max) * 100)} % de la limite du régime`}><div className={`h-full rounded-full ${over ? 'bg-rose-600' : 'bg-primary'}`} style={{ width: `${Math.min(100, (turnover / regime.max) * 100)}%` }} /></div> : null}
          {regime?.max ? <p className="mt-1 text-xs text-slate-500">{Math.round((turnover / regime.max) * 100)} % de la limite de ton régime ({formatMoney(regime.max)}).</p> : null}
        </section>
        <p className="mt-5 border-t border-slate-200 pt-3 text-xs text-slate-500">Document de préparation, à faire valider par un comptable. Il ne remplace ni la déclaration sur e-impots, ni la facture normalisée électronique (FNE) ou le reçu normalisé (RNE) de la DGI.</p>
      </article>
    </main>
  )
}

function Table({ title, head, rows, total, format }: { title: string; head: string[]; rows: Array<{ label: string; values: number[] }>; total: { label: string; values: number[] }; format: (value: number) => string }) {
  const cell = (index: number, count: number) => `whitespace-nowrap py-1.5 pl-3 text-right tabular-nums ${index < count - 1 ? 'hidden sm:table-cell print:table-cell' : ''}`
  return (
    <section className="mt-5">
      <table className="w-full">
        <caption className="pb-1 text-left font-semibold">{title}</caption>
        <thead className={head.length === 1 ? 'sr-only' : ''}><tr className="border-b border-slate-200 text-xs text-slate-500"><th className="py-1 text-left font-medium">Origine</th>{head.map((label, index) => <th key={label} className={`${cell(index, head.length)} font-medium`}>{label}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{rows.length ? rows.map((row) => <tr key={row.label}><td className="py-1.5 text-slate-600">{row.label}</td>{row.values.map((value, index) => <td key={index} className={cell(index, row.values.length)}>{format(value)}</td>)}</tr>) : <tr><td className="py-1.5 text-slate-500" colSpan={head.length + 1}>Rien sur cette période.</td></tr>}</tbody>
        <tfoot><tr className="border-t border-slate-300 font-semibold"><td className="py-1.5">{total.label}</td>{total.values.map((value, index) => <td key={index} className={cell(index, total.values.length)}>{format(value)}</td>)}</tr></tfoot>
      </table>
    </section>
  )
}
