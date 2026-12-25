'use client'

import { useCompany, useMoney } from '~/context/CompanyContext'

export const paymentLabels: Record<string, string> = { cash: 'Espèces', mobile: 'Mobile money', card: 'Carte' }

export type TicketData = {
  reference: string; date: string | Date; customer: string; cashier?: string; paymentMethod: string; refunded?: boolean
  subtotal: number; discount: number; total: number; cashReceived: number | null
  lines: Array<{ name: string; sku: string; quantity: number; unitPrice: number; total: number }>
}

export function TicketPaper({ ticket }: { ticket: TicketData }) {
  const { formatMoney } = useMoney()
  const { activeCompany } = useCompany()
  const change = ticket.cashReceived === null ? 0 : ticket.cashReceived - ticket.total
  const rows: Array<[string, string]> = [
    ['Ticket', ticket.reference], ['Date', new Date(ticket.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })],
    ['Client', ticket.customer], ...(ticket.cashier ? [['Vendeur', ticket.cashier] as [string, string]] : []), ['Paiement', paymentLabels[ticket.paymentMethod] ?? ticket.paymentMethod],
  ]
  return (
    <div className="ticket-print-area rounded-lg border border-slate-200 p-5 text-sm">
      <p className="text-center text-base font-semibold">{activeCompany.name}</p>
      {ticket.refunded ? <p className="mt-1 text-center font-semibold uppercase">Remboursé</p> : null}
      <dl className="my-4 space-y-0.5 border-y border-dashed border-slate-300 py-3 text-xs">
        {rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt className="text-slate-500">{label}</dt><dd className="text-right font-medium">{value}</dd></div>)}
      </dl>
      <div className="space-y-2">
        {ticket.lines.map((line, index) => (
          <div key={index}>
            <div className="flex justify-between gap-3 font-medium"><span>{line.name}</span><span className="tabular-nums">{formatMoney(line.total)}</span></div>
            <p className="text-xs text-slate-500">{line.quantity} × {formatMoney(line.unitPrice)}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 space-y-1 border-t border-dashed border-slate-300 pt-3 tabular-nums">
        {ticket.discount ? <><Line label="Sous-total" value={formatMoney(ticket.subtotal)} /><Line label="Remise" value={`−${formatMoney(ticket.discount)}`} /></> : null}
        <div className="flex justify-between text-base font-semibold"><span>Total</span><span>{formatMoney(ticket.total)}</span></div>
        {ticket.cashReceived !== null ? <><Line label="Reçu" value={formatMoney(ticket.cashReceived)} /><Line label="Monnaie rendue" value={formatMoney(change)} /></> : null}
      </div>
      <p className="mt-4 text-center text-xs text-slate-500">Merci pour votre achat.</p>
    </div>
  )
}

function Line({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between text-xs"><span className="text-slate-500">{label}</span><span>{value}</span></div>
}
