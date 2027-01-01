'use client'

import { AlertTriangle, ArrowRight, Banknote, Boxes, CheckCircle2, Clock, Contact, FileText, Package, ReceiptText, ShoppingCart, TrendingDown, TrendingUp, Truck, UserPlus, Wallet } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { FlowChart } from '~/components/FlowChart'
import { StatCard, buttonClass } from '~/components/ui'
import { useMoney } from '~/context/CompanyContext'
import Link from 'next/link'
import type { DashboardTodo, getDashboardData } from '~/server/queries/dashboard'

type Data = Awaited<ReturnType<typeof getDashboardData>>

const todoIcons: Record<DashboardTodo['kind'], LucideIcon> = {
  negative_account: Wallet,
  overdue_invoice: ReceiptText,
  supplier_due: Truck,
  low_stock: Package,
  stale_pos_session: Clock,
  expiring_quote: FileText,
  draft_invoices: FileText,
}

const toneClasses: Record<DashboardTodo['tone'], string> = {
  red: 'bg-rose-50 text-rose-600',
  amber: 'bg-amber-50 text-amber-600',
  blue: 'bg-sky-50 text-sky-600',
}

function greeting() {
  const hour = new Date().getHours()
  return hour < 12 ? 'Bonjour' : hour < 18 ? 'Bon après-midi' : 'Bonsoir'
}

export function DashboardView({ data }: { data: Data }) {
  const { formatMoney } = useMoney()

  const steps = [
    { done: data.setup.hasItems, title: 'Ajouter tes produits ou services', to: '/products-services', icon: Package },
    { done: data.setup.hasCustomers, title: 'Enregistrer tes premiers clients', to: '/crm/customers', icon: Contact },
    { done: data.setup.hasSale, title: 'Faire une vente ou une facture', to: '/pos/register', icon: ShoppingCart },
    { done: data.setup.hasTeam, title: 'Inviter ton équipe', to: '/settings', icon: UserPlus },
  ]
  const remainingSteps = steps.filter((step) => !step.done).length

  const actions = [
    { title: 'Nouvelle vente', icon: ShoppingCart, to: '/pos/register', show: data.can.pos },
    { title: 'Nouvelle facture', icon: ReceiptText, to: '/invoices?new=1', show: data.can.invoices },
    { title: 'Dépense', icon: TrendingDown, to: '/finance/expenses?new=1', show: data.can.finance },
    { title: 'Produit', icon: Boxes, to: '/products-services?new=1', show: data.can.stock },
  ].filter((action) => action.show)

  return (
    <main className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
      <div className="mb-4">
        <h1 className="text-xl font-semibold text-slate-950">{greeting()}</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          {data.todo.length ? `${data.todo.length} point${data.todo.length > 1 ? 's' : ''} demande${data.todo.length > 1 ? 'nt' : ''} ton attention.` : 'Tout est à jour. Bonne journée !'}
        </p>
      </div>

      {actions.length ? <nav aria-label="Actions rapides" className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">{actions.map((action, index) => <Link key={action.title} href={action.to} className={index ? buttonClass.secondary : buttonClass.primary}><action.icon className="size-4" />{action.title}</Link>)}</nav> : null}

      <section className="stat-grid">
        {data.balance !== null ? <StatCard icon={Banknote} title="Argent disponible" value={formatMoney(data.balance)} tone={data.balance < 0 ? 'alert' : 'default'} detail={data.balance < 0 ? 'Il manque des entrées : voir « À traiter »' : 'Caisse et comptes actifs'} /> : null}
        {data.can.pos ? <StatCard icon={ShoppingCart} title="Caisse du jour" value={formatMoney(data.todaySales.total)} detail={`${data.todaySales.count} ticket${data.todaySales.count > 1 ? 's' : ''}`} /> : null}
        {data.can.finance ? <StatCard icon={TrendingUp} title="Recettes du mois" value={formatMoney(data.monthIncome)} tone="success" detail={`Dépenses : ${formatMoney(data.monthExpense)}`} /> : null}
        {data.can.stock ? <StatCard icon={Boxes} title="Stock bas" value={data.lowStockCount.toString()} tone={data.lowStockCount ? 'alert' : 'default'} detail="Articles sous le seuil" /> : null}
      </section>

      {remainingSteps ? (
        <section className="panel rounded-xl px-4 py-3">
          <div className="mb-2 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-950">Premiers pas</h2>
              <p className="text-xs text-slate-500">{steps.length - remainingSteps} sur {steps.length} terminés</p>
            </div>
            <div className="h-1.5 w-32 rounded-full bg-slate-100">
              <div className="h-1.5 rounded-full bg-orange-500" style={{ width: `${((steps.length - remainingSteps) / steps.length) * 100}%` }} />
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {steps.filter((step) => !step.done).map((step) => {
              const Icon = step.icon
              return (
                <Link key={step.title} href={step.to} className="list-row flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-800">
                  <span className="grid size-7 place-items-center rounded-full bg-slate-100 text-slate-600"><Icon className="size-3.5" /></span>
                  <span className="flex-1">{step.title}</span>
                  <ArrowRight className="size-4 text-slate-400" />
                </Link>
              )
            })}
          </div>
        </section>
      ) : null}

      <section className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="panel overflow-hidden rounded-xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <h2 className="font-semibold text-slate-950">À traiter</h2>
            {data.todo.length ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{data.todo.length}</span> : null}
          </div>
          {data.todo.length ? (
            <div className="divide-y divide-slate-100">
              {data.todo.map((item) => {
                const Icon = todoIcons[item.kind] ?? AlertTriangle
                return (
                  <Link key={item.id} href={item.to} className="list-row flex items-center gap-3 px-4 py-2.5">
                    <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${toneClasses[item.tone]}`}><Icon className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-950">{item.title}</span>
                      <span className="block truncate text-xs text-slate-500">{item.detail}</span>
                    </span>
                    {item.amount ? <span className="shrink-0 text-sm font-semibold text-slate-950">{formatMoney(item.amount)}</span> : null}
                    <ArrowRight className="size-4 shrink-0 text-slate-300" />
                  </Link>
                )
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center px-5 py-10 text-center">
              <span className="mb-3 grid size-11 place-items-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircle2 className="size-5" /></span>
              <p className="font-semibold text-slate-950">Rien d’urgent</p>
              <p className="mt-1 text-sm text-slate-500">Pas de facture en retard, de fournisseur à payer ni de rupture.</p>
            </div>
          )}
        </div>

      {data.can.finance ? (
        <section className="panel rounded-xl">
          <h2 className="border-b border-slate-200 px-4 py-2.5 font-semibold text-slate-950">Recettes et dépenses, 30 derniers jours</h2>
          <FlowChart title="Recettes et dépenses par jour" points={data.flows.map((row) => {
            const date = new Date(`${row.day}T00:00:00`)
            return { key: row.day, income: row.income, expense: row.expense, label: date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }), short: date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) }
          })} />
        </section>
      ) : null}

      </section>
      {data.topProducts.length ? (
        <section className="panel mt-4 rounded-xl">
          <h2 className="border-b border-slate-200 px-4 py-2.5 font-semibold text-slate-950">Articles les plus vendus en caisse</h2>
          <ul className="divide-y divide-slate-100">
            {data.topProducts.map((row) => <li key={row.name} className="flex justify-between gap-4 px-4 py-2.5 text-sm"><span className="truncate font-medium text-slate-950">{row.name} <span className="font-normal text-slate-500">× {row.quantity}</span></span><span className="shrink-0 font-semibold tabular-nums">{formatMoney(row.total)}</span></li>)}
          </ul>
        </section>
      ) : null}
    </main>
  )
}
