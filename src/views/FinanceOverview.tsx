'use client'

import { Activity, ArrowDownRight, ArrowUpRight, Banknote, Plus, Wallet } from 'lucide-react'
import { useState } from 'react'
import { PeriodFilter } from '~/components/PeriodFilter'
import { TransactionFormModal, TransactionList, accountTypeLabels } from '~/components/finance'
import { EmptyState, PageHeader, StatCard, buttonClass } from '~/components/ui'
import { useMoney } from '~/context/CompanyContext'
import Link from 'next/link'
import type { getFinanceData } from '~/server/queries/finance'

type Data = Awaited<ReturnType<typeof getFinanceData>>

export function FinanceOverviewView({ data }: { data: Data }) {
  const { formatMoney, formatSignedMoney } = useMoney()
  const [adding, setAdding] = useState<'Income' | 'Expense' | null>(null)

  const accounts = data.accounts.filter((account) => account.status !== 'Archived')
  const totalBalance = accounts.reduce((sum, account) => sum + account.balance, 0)
  const { income: totalIncome, expense: totalExpense, refunds } = data.totals
  const profit = totalIncome - totalExpense

  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader
        title="Trésorerie"
        description="Caisse, mobile money, banque, recettes, dépenses et résultat de la période."
        actions={data.canManage ? (
          <>
            <button type="button" onClick={() => setAdding('Income')} className={buttonClass.secondary}><ArrowUpRight className="size-4" />Recette</button>
            <button type="button" onClick={() => setAdding('Expense')} className={buttonClass.primary}><Plus className="size-4" />Dépense</button>
          </>
        ) : undefined}
      />

      <PeriodFilter from={data.period.from} to={data.period.to} />

      <div className="stat-grid">
        <StatCard title="Solde disponible" value={formatMoney(totalBalance)} icon={Banknote} detail={`${accounts.length} compte${accounts.length > 1 ? 's' : ''} actif${accounts.length > 1 ? 's' : ''}`} />
        <StatCard title="Recettes" value={formatMoney(totalIncome)} icon={ArrowUpRight} tone="success" detail={refunds ? `${formatMoney(refunds)} remboursés déduits` : data.totals.capital ? `Hors apports : ${formatMoney(data.totals.capital)}` : 'Sur la période'} />
        <StatCard title="Dépenses" value={formatMoney(totalExpense)} icon={ArrowDownRight} tone={totalExpense > totalIncome ? 'alert' : 'default'} detail="Sur la période" />
        <StatCard title="Résultat" value={formatSignedMoney(Math.abs(profit), profit >= 0 ? '+' : '-')} icon={Activity} tone={profit < 0 ? 'alert' : 'success'} detail="Recettes − dépenses" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[0.8fr_1.2fr]">
        <section className="panel overflow-hidden rounded-xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <div>
              <h2 className="font-semibold text-slate-950">Comptes</h2>
              <p className="text-xs text-slate-500">Où se trouve l'argent disponible.</p>
            </div>
            <Link href="/finance/bank-accounts" className="text-xs font-semibold text-slate-500 hover:text-slate-950">Gérer</Link>
          </div>
          {accounts.length ? (
            <div className="divide-y divide-slate-100">
              {accounts.map((account) => (
                <div key={account.id} className="list-row flex items-center justify-between gap-4 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-950">{account.name}</p>
                    <p className="truncate text-xs text-slate-500">{accountTypeLabels[account.type] ?? account.type}</p>
                  </div>
                  <p className={`shrink-0 text-sm font-semibold ${account.balance < 0 ? 'text-rose-600' : 'text-slate-950'}`}>{formatMoney(account.balance)}</p>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Wallet}
              title="Aucun compte"
              text="Crée ta caisse et tes comptes pour suivre ton argent."
              action={<Link href="/finance/bank-accounts" className={buttonClass.primary}>Créer un compte</Link>}
            />
          )}
        </section>

        <section className="panel overflow-hidden rounded-xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <div>
              <h2 className="font-semibold text-slate-950">Derniers mouvements</h2>
              <p className="text-xs text-slate-500">Les opérations saisies à la main sont modifiables.</p>
            </div>
            <div className="flex gap-3">
              <Link href="/finance/revenues" className="text-xs font-semibold text-slate-500 hover:text-slate-950">Recettes</Link>
              <Link href="/finance/expenses" className="text-xs font-semibold text-slate-500 hover:text-slate-950">Dépenses</Link>
            </div>
          </div>
          <TransactionList transactions={data.transactions.slice(0, 8)} accounts={data.accounts} empty="Aucun mouvement sur cette période" />
        </section>
      </div>

      {adding ? <TransactionFormModal type={adding} accounts={data.accounts} onClose={() => setAdding(null)} /> : null}
    </main>
  )
}
