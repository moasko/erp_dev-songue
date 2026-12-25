'use client'

import { Pencil, Printer, ReceiptText, RotateCcw, Search } from 'lucide-react'
import { useRouter } from 'next/navigation'
import * as React from 'react'
import { DateRangeFilter, matchesDatePreset, todayInputValue, type DatePreset } from '~/components/DateRangeFilter'
import { TicketPaper, paymentLabels, type TicketData } from '~/components/Ticket'
import { Badge, EmptyState, Field, FormActions, Modal, PageHeader, StatCard, buttonClass, inputClass, useAction } from '~/components/ui'
import { useMoney } from '~/context/CompanyContext'
import { refundPosTicket, updatePosTicket } from '~/server/actions/pos'
import type { getPosData } from '~/server/queries/pos'
import { unwrap } from '~/utils/action'
import { useUrlIntent } from '~/utils/hooks'
import { printArea } from '~/utils/print'

type Data = Awaited<ReturnType<typeof getPosData>>
type Ticket = Data['tickets'][number]
type Method = 'cash' | 'mobile' | 'card'

const toPaper = (ticket: Ticket): TicketData => ({
  reference: ticket.reference, date: ticket.date, customer: ticket.description, cashier: ticket.cashier.name, paymentMethod: ticket.paymentMethod, refunded: ticket.status === 'Refunded',
  subtotal: ticket.subtotalCents, discount: ticket.discountCents, total: ticket.amount, cashReceived: ticket.cashReceived,
  lines: ticket.lines.map((line) => ({ name: line.name, sku: line.sku, quantity: line.quantity, unitPrice: line.unitPrice, total: line.totalCents })),
})

export function TicketHistoryView({ data }: { data: Data }) {
  const { formatMoney } = useMoney()
  const [query, setQuery] = React.useState('')
  const [preset, setPreset] = React.useState<DatePreset | 'all'>('month')
  const [start, setStart] = React.useState(todayInputValue())
  const [end, setEnd] = React.useState(todayInputValue())
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [mode, setMode] = React.useState<'view' | 'edit' | 'refund'>('view')
  useUrlIntent({ onQuery: (value) => { setQuery(value); setPreset('all') } })

  const inPeriod = data.tickets.filter((ticket) => preset === 'all' || matchesDatePreset(ticket.date, preset, start, end))
  const needle = query.trim().toLowerCase()
  const visible = inPeriod.filter((ticket) => !needle || `${ticket.reference} ${ticket.description} ${ticket.cashier.name}`.toLowerCase().includes(needle))
  const paid = inPeriod.filter((ticket) => ticket.status === 'Completed')
  const selected = data.tickets.find((ticket) => ticket.id === selectedId)
  const open = (ticket: Ticket) => { setSelectedId(ticket.id); setMode('view') }

  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader title="Tickets" description="Retrouve une vente, réimprime son ticket ou rembourse-la." />
      <div className="stat-grid">
        <StatCard title="Ventes" value={formatMoney(paid.reduce((sum, ticket) => sum + ticket.amount, 0))} />
        <StatCard title="Tickets payés" value={String(paid.length)} />
        <StatCard title="Remboursés" value={String(inPeriod.length - paid.length)} />
      </div>
      <div className="mb-4"><DateRangeFilter preset={preset as DatePreset} startDate={start} endDate={end} onPresetChange={setPreset} onStartDateChange={setStart} onEndDateChange={setEnd} /></div>
      <section className="panel overflow-hidden rounded-xl">
        <label className="relative block border-b border-slate-200 p-3">
          <Search className="pointer-events-none absolute left-6 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Numéro, client ou vendeur" aria-label="Rechercher un ticket" className={`${inputClass} pl-9`} />
        </label>
        {visible.length ? (
          <ul className="divide-y divide-slate-100">
            {visible.map((ticket) => (
              <li key={ticket.id}>
                <button type="button" onClick={() => open(ticket)} className="list-row flex w-full items-center gap-4 px-4 py-2.5 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-950">{ticket.reference} <span className="font-normal text-slate-500">· {ticket.description}</span></span>
                    <span className="block truncate text-xs text-slate-500">{new Date(ticket.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · {paymentLabels[ticket.paymentMethod] ?? ticket.paymentMethod} · {ticket.cashier.name}</span>
                  </span>
                  {ticket.status === 'Refunded' ? <Badge tone="amber">Remboursé</Badge> : null}
                  <span className={`shrink-0 text-sm font-semibold tabular-nums ${ticket.status === 'Refunded' ? 'text-slate-400 line-through' : 'text-slate-950'}`}>{formatMoney(ticket.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={ReceiptText} title={data.tickets.length ? 'Aucun ticket trouvé' : 'Aucune vente en caisse'} text={data.tickets.length ? 'Change la période ou la recherche.' : 'Les ventes encaissées apparaîtront ici.'} />}
        {data.tickets.length >= 300 ? <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">Les 300 derniers tickets sont affichés.</p> : null}
      </section>

      {selected ? (
        <Modal title={mode === 'edit' ? `Corriger ${selected.reference}` : mode === 'refund' ? `Rembourser ${selected.reference}` : selected.reference} size="sm" onClose={() => setSelectedId(null)}>
          {mode === 'view' ? (
            <>
              <TicketPaper ticket={toPaper(selected)} />
              {selected.refundReason ? <p className="mt-3 text-sm text-slate-500">Motif du remboursement : {selected.refundReason}</p> : null}
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={() => printArea('.ticket-print-area')} className={`${buttonClass.secondary} flex-1`}><Printer className="size-4" />Imprimer</button>
                {data.canManage && selected.status === 'Completed' ? <>
                  <button type="button" onClick={() => setMode('edit')} className={`${buttonClass.secondary} flex-1`}><Pencil className="size-4" />Corriger</button>
                  <button type="button" onClick={() => setMode('refund')} className={`${buttonClass.secondary} flex-1`}><RotateCcw className="size-4" />Rembourser</button>
                </> : null}
              </div>
            </>
          ) : mode === 'refund' ? <RefundForm ticket={selected} onDone={() => setMode('view')} /> : <EditForm ticket={selected} customers={data.customers} onDone={() => setMode('view')} />}
        </Modal>
      ) : null}
    </main>
  )
}

function RefundForm({ ticket, onDone }: { ticket: Ticket; onDone: () => void }) {
  const router = useRouter()
  const { formatMoney } = useMoney()
  const { run, pending } = useAction()
  return (
    <form onSubmit={async (event) => {
      event.preventDefault()
      const reason = String(new FormData(event.currentTarget).get('reason'))
      if (!(await run(() => unwrap(refundPosTicket({ ticketId: ticket.id, reason })), 'Ticket remboursé.'))) return
      router.refresh(); onDone()
    }}>
      <p className="mb-4 text-sm text-slate-600">{formatMoney(ticket.amount)} seront rendus ({(paymentLabels[ticket.paymentMethod] ?? ticket.paymentMethod).toLowerCase()}) et les produits reviendront en stock.</p>
      <Field label="Motif"><input name="reason" required autoFocus placeholder="Ex. : article défectueux" className={inputClass} /></Field>
      <FormActions onCancel={onDone} pending={pending} submitLabel="Rembourser" />
    </form>
  )
}

function EditForm({ ticket, customers, onDone }: { ticket: Ticket; customers: Data['customers']; onDone: () => void }) {
  const router = useRouter()
  const { run, pending } = useAction()
  return (
    <form className="grid gap-4" onSubmit={async (event) => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const result = await run(() => unwrap(updatePosTicket({
        ticketId: ticket.id, customerId: String(form.get('customer')) || undefined, paymentMethod: form.get('method') as Method,
        lines: ticket.lines.map((line) => ({ lineId: line.id, quantity: Number(form.get(line.id)) })),
      })), 'Ticket corrigé.')
      if (!result) return
      router.refresh(); onDone()
    }}>
      {ticket.lines.map((line) => <Field key={line.id} label={line.name}><input name={line.id} type="number" min={1} required defaultValue={line.quantity} className={inputClass} /></Field>)}
      <Field label="Client"><select name="customer" defaultValue={ticket.customerId ?? ''} className={inputClass}><option value="">Client comptoir</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></Field>
      <Field label="Paiement"><select name="method" defaultValue={ticket.paymentMethod} className={inputClass}>{Object.entries(paymentLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
      <FormActions onCancel={onDone} pending={pending} />
    </form>
  )
}
