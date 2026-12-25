'use client'

import { ArrowLeft, Mail, MessageCircle, Phone } from 'lucide-react'
import Link from 'next/link'
import * as React from 'react'
import { whatsappNumber } from '~/components/documents'
import { Badge, StatCard, buttonClass, formatDate } from '~/components/ui'
import { useMoney } from '~/context/CompanyContext'
import type { getCustomerDetail } from '~/server/queries/crm'
import { invoiceDue, invoiceStatus, invoiceStatuses } from './Invoices'

type Data = NonNullable<Awaited<ReturnType<typeof getCustomerDetail>>>
type Row = { id: string; date: Date; title: string; badge: React.ReactNode; amount: number; href: string }

export function CustomerDetailView({ data }: { data: Data }) {
  const { formatMoney } = useMoney()
  const { customer } = data
  const issued = data.invoices.filter((invoice) => !['Draft', 'Cancelled'].includes(invoice.status))
  const tickets = data.tickets.filter((ticket) => ticket.status === 'Completed')
  const due = issued.reduce((sum, invoice) => sum + invoiceDue(invoice), 0)
  const late = issued.filter((invoice) => invoiceStatus(invoice) === 'Overdue').length
  const rows: Row[] = [
    ...data.invoices.map((invoice) => { const [label, tone] = invoiceStatuses[invoiceStatus(invoice)]; return { id: invoice.id, date: invoice.issueDate, title: invoice.status === 'Draft' ? 'Brouillon de facture' : `Facture ${invoice.number}`, badge: <Badge tone={tone}>{label}</Badge>, amount: invoice.totalCents, href: `/invoices?id=${invoice.id}` } }),
    ...data.quotes.map((quote) => ({ id: quote.id, date: quote.issueDate, title: `Devis ${quote.reference} · ${quote.title}`, badge: <Badge>Devis</Badge>, amount: quote.totalCents, href: `/quotes?id=${quote.id}` })),
    ...data.tickets.map((ticket) => ({ id: ticket.id, date: ticket.createdAt, title: `Ticket ${ticket.reference}`, badge: ticket.status === 'Refunded' ? <Badge tone="red">Remboursé</Badge> : <Badge tone="green">Payé</Badge>, amount: ticket.totalCents, href: `/pos/history?q=${encodeURIComponent(ticket.reference)}` })),
  ].sort((a, b) => b.date.getTime() - a.date.getTime())
  return (
    <main className="mx-auto max-w-5xl px-4 py-4 sm:px-6">
      <Link href="/crm/customers" className="mb-2 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-950"><ArrowLeft className="size-4" />Clients</Link>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0"><h1 className="text-xl font-semibold text-slate-950">{customer.name}</h1><p className="mt-0.5 text-sm text-slate-500">{[customer.phone, customer.email, [customer.address, customer.city].filter(Boolean).join(', '), customer.taxId ? `NCC / RCCM ${customer.taxId}` : ''].filter(Boolean).join(' · ') || 'Aucune coordonnée'}</p>{customer.notes ? <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{customer.notes}</p> : null}</div>
        <div className="flex flex-wrap gap-2">
          {customer.phone ? <><a href={`tel:${customer.phone}`} className={buttonClass.secondary}><Phone className="size-4" />Appeler</a><a href={`https://wa.me/${whatsappNumber(customer.phone)}`} target="_blank" rel="noopener noreferrer" className={buttonClass.secondary}><MessageCircle className="size-4" />WhatsApp</a></> : null}
          {customer.email ? <a href={`mailto:${customer.email}`} className={buttonClass.secondary}><Mail className="size-4" />E-mail</a> : null}
        </div>
      </div>
      <div className="stat-grid">
        <StatCard title="Total acheté" value={formatMoney(issued.reduce((sum, invoice) => sum + invoice.totalCents, 0) + tickets.reduce((sum, ticket) => sum + ticket.totalCents, 0))} detail={`${issued.length} facture${issued.length > 1 ? 's' : ''}, ${tickets.length} ticket${tickets.length > 1 ? 's' : ''}`} />
        <StatCard title="Reste à payer" value={formatMoney(due)} tone={late ? 'alert' : 'default'} detail={late ? `${late} facture${late > 1 ? 's' : ''} en retard` : due ? 'Dans les délais' : 'À jour'} />
        <StatCard title="Dernière activité" value={rows.length ? formatDate(rows[0].date) : 'Aucune'} />
      </div>
      <section className="panel overflow-hidden rounded-xl">
        <h2 className="border-b border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-950">Historique</h2>
        {rows.length ? <div className="divide-y divide-slate-100">{rows.map((row) => <Link key={row.id} href={row.href} className="list-row flex items-center justify-between gap-3 px-4 py-2.5"><span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-950">{row.title}</span><span className="text-xs text-slate-500">{formatDate(row.date)}</span></span><span className="flex shrink-0 flex-col items-end gap-0.5 sm:flex-row sm:items-center sm:gap-3">{row.badge}<span className="text-sm font-semibold tabular-nums text-slate-950 sm:w-32 sm:text-right">{formatMoney(row.amount)}</span></span></Link>)}</div> : <p className="px-4 py-6 text-sm text-slate-500">Aucun document pour ce client.</p>}
      </section>
    </main>
  )
}
