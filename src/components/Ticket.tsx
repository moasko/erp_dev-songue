'use client'

import { Printer } from 'lucide-react'
import * as React from 'react'
import { useCompany, useMoney } from '~/context/CompanyContext'
import { printReceipt, type RollWidth } from '~/utils/print'
import { vatRate } from '~/utils/tax'
import { buttonClass, inputClass } from './styles'

export const paymentLabels: Record<string, string> = { cash: 'Espèces', mobile: 'Mobile money', card: 'Carte' }

export type TicketData = {
  reference: string; date: string | Date; customer: string; cashier?: string; paymentMethod: string; refunded?: boolean
  subtotal: number; discount: number; tax: number; total: number; cashReceived: number | null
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
      <div className="text-center text-xs">
        {activeCompany.logoUrl ? <img src={activeCompany.logoUrl} alt="" className="mx-auto mb-1 h-12 max-w-32 object-contain" /> : null}
        <p className="text-base font-semibold">{activeCompany.legalName || activeCompany.name}</p>
        {activeCompany.address ? <p className="whitespace-pre-line">{activeCompany.address}</p> : null}
        {activeCompany.phone ? <p>Tél. {activeCompany.phone}</p> : null}
        {activeCompany.taxId ? <p>NCC / RCCM : {activeCompany.taxId}</p> : null}
      </div>
      {ticket.refunded ? <p className="mt-1 text-center font-semibold uppercase">Remboursé</p> : null}
      <dl className="my-4 space-y-0.5 border-y border-dashed border-slate-300 py-3 text-xs">
        {rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt className="text-slate-500">{label}</dt><dd className="text-right font-medium">{value}</dd></div>)}
      </dl>
      <div className="space-y-2">
        {ticket.lines.map((line, index) => (
          <div key={index}>
            <div className="flex justify-between gap-3 font-medium"><span className="min-w-0 break-words">{line.name}</span><span className="shrink-0 tabular-nums">{formatMoney(line.total)}</span></div>
            <p className="text-xs text-slate-500">{line.quantity} × {formatMoney(line.unitPrice)}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 space-y-1 border-t border-dashed border-slate-300 pt-3 tabular-nums">
        {ticket.discount ? <><Line label="Sous-total" value={formatMoney(ticket.subtotal)} /><Line label="Remise" value={`−${formatMoney(ticket.discount)}`} /></> : null}
        <div className="flex justify-between text-base font-semibold"><span>Total</span><span>{formatMoney(ticket.total)}</span></div>
        {ticket.tax ? <Line label={`dont TVA ${vatRate} %`} value={formatMoney(ticket.tax)} /> : null}
        {ticket.cashReceived !== null ? <><Line label="Reçu" value={formatMoney(ticket.cashReceived)} /><Line label="Monnaie rendue" value={formatMoney(change)} /></> : null}
      </div>
      <p className="mt-4 text-center text-xs text-slate-500">Merci pour votre achat.</p>
    </div>
  )
}

const widthKey = 'largeur-recu'

// La largeur du rouleau est propre à chaque poste : elle est retenue sur l'appareil.
export function PrintReceipt() {
  const [width, setWidth] = React.useState<RollWidth>(80)
  React.useEffect(() => { if (localStorage.getItem(widthKey) === '58') setWidth(58) }, [])
  return (
    <div className="flex gap-2">
      <button type="button" onClick={() => printReceipt(width)} className={`${buttonClass.secondary} flex-1`}><Printer className="size-4" />Imprimer le reçu</button>
      <select value={width} onChange={(event) => { const next = Number(event.target.value) as RollWidth; setWidth(next); localStorage.setItem(widthKey, String(next)) }} aria-label="Largeur du papier" className={`${inputClass} max-w-28`}><option value={80}>80 mm</option><option value={58}>58 mm</option></select>
    </div>
  )
}

function Line({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between text-xs"><span className="text-slate-500">{label}</span><span>{value}</span></div>
}
