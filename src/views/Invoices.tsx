'use client'

import { FileCheck2, Pencil, Plus, Printer, ReceiptText, Send, Trash2, Wallet, XCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import * as React from 'react'
import { DocumentEditor, DocumentPaper, DocumentRow, ListToolbar, PaymentList, PaymentModal, ShareButtons, startOfToday, type DocumentPayload } from '~/components/documents'
import { Badge, EmptyState, Modal, PageHeader, StatCard, buttonClass, formatDate, useAction, useFeedback } from '~/components/ui'
import { Can, useCan, useMoney } from '~/context/CompanyContext'
import { cancelSalesInvoice, cancelSalesInvoicePayment, createInvoiceFromQuote, createSalesInvoice, deleteSalesInvoice, issueSalesInvoice, recordSalesInvoicePayment, updateSalesInvoice } from '~/server/actions/invoices'
import type { getSalesInvoicesData } from '~/server/queries/sales'
import { unwrap } from '~/utils/action'
import { useUrlIntent } from '~/utils/hooks'
import { printArea } from '~/utils/print'

type Data = Awaited<ReturnType<typeof getSalesInvoicesData>>
type Invoice = Data['invoices'][number]
type Status = 'Draft' | 'Sent' | 'PartiallyPaid' | 'Overdue' | 'Paid' | 'Cancelled'
type Filter = 'all' | 'Draft' | 'open' | 'Overdue' | 'Paid' | 'Cancelled'

export const invoiceStatuses: Record<Status, [string, 'slate' | 'blue' | 'amber' | 'green' | 'red']> = { Draft: ['Brouillon', 'slate'], Sent: ['À encaisser', 'blue'], PartiallyPaid: ['Payée en partie', 'amber'], Overdue: ['En retard', 'red'], Paid: ['Payée', 'green'], Cancelled: ['Annulée', 'slate'] }
const isOpen = (status: string) => ['Sent', 'PartiallyPaid', 'Overdue'].includes(status)

export function invoiceStatus(invoice: Pick<Invoice, 'status' | 'dueDate'>): Status {
  if (isOpen(invoice.status) && invoice.dueDate && new Date(invoice.dueDate) < startOfToday()) return 'Overdue'
  return (invoice.status === 'Overdue' ? 'Sent' : invoice.status) as Status
}
export const invoiceDue = (invoice: Pick<Invoice, 'totalCents' | 'paidCents' | 'status'>) => isOpen(invoice.status) ? Math.max(0, invoice.totalCents - invoice.paidCents) : 0

export function InvoicesView({ data }: { data: Data }) {
  const router = useRouter()
  const { formatMoney } = useMoney()
  const { confirm } = useFeedback()
  const { run, pending } = useAction()
  const canUpdate = useCan()('invoice.update')
  const [filter, setFilter] = React.useState<Filter>('all')
  const [query, setQuery] = React.useState('')
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [editing, setEditing] = React.useState<Invoice | 'new' | null>(null)
  const [paying, setPaying] = React.useState<Invoice | null>(null)
  const [pickingQuote, setPickingQuote] = React.useState(false)
  useUrlIntent({ onNew: () => setEditing('new'), onId: setSelectedId, onQuery: setQuery })

  const selected = data.invoices.find((invoice) => invoice.id === selectedId) ?? null
  const inFilter = (invoice: Invoice, key: Filter) => key === 'all' || (key === 'open' ? isOpen(invoice.status) : invoiceStatus(invoice) === key)
  const needle = query.trim().toLowerCase()
  const visible = data.invoices.filter((invoice) => inFilter(invoice, filter) && (!needle || [invoice.number, invoice.customer?.name, invoice.quote?.reference].some((value) => value?.toLowerCase().includes(needle))))
  const monthStart = startOfToday(); monthStart.setDate(1)
  const due = (key: Filter) => data.invoices.filter((invoice) => inFilter(invoice, key)).reduce((sum, invoice) => sum + invoiceDue(invoice), 0)
  const count = (key: Filter) => data.invoices.filter((invoice) => inFilter(invoice, key)).length
  const collected = data.invoices.flatMap((invoice) => invoice.payments).filter((payment) => new Date(payment.date) >= monthStart).reduce((sum, payment) => sum + payment.amount, 0)

  async function save({ date, title: _title, terms: _terms, ...payload }: DocumentPayload, issue: boolean) {
    const body = { ...payload, dueDate: date || undefined, issue }
    const saved = await unwrap(editing && editing !== 'new' ? updateSalesInvoice({ ...body, invoiceId: editing.id }) : createSalesInvoice(body))
    setEditing(null)
    setSelectedId(saved.id)
    router.refresh()
  }

  async function act(ask: Parameters<typeof confirm>[0], work: () => Promise<unknown>, message: string) {
    if (!await confirm(ask) || !await run(work, message)) return false
    router.refresh()
    return true
  }

  async function fromQuote(quoteId: string) {
    const invoice = await run(() => unwrap(createInvoiceFromQuote({ quoteId })), 'Brouillon créé depuis le devis.')
    if (!invoice) return
    setPickingQuote(false)
    setSelectedId(invoice.id)
    router.refresh()
  }

  const late = selected ? invoiceStatus(selected) === 'Overdue' : false
  const rest = selected ? invoiceDue(selected) : 0
  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader title="Factures" description="Facture, encaisse et relance tes clients." actions={<Can do="invoice.create">
        {data.quotes.length ? <button type="button" onClick={() => setPickingQuote(true)} className={buttonClass.secondary}><FileCheck2 className="size-4" />Depuis un devis</button> : null}
        <button type="button" onClick={() => setEditing('new')} className={buttonClass.primary}><Plus className="size-4" />Nouvelle facture</button>
      </Can>} />
      <div className="stat-grid">
        <StatCard title="Reste à encaisser" value={formatMoney(due('open'))} detail={`${count('open')} facture${count('open') > 1 ? 's' : ''}`} />
        <StatCard title="En retard" value={formatMoney(due('Overdue'))} tone={count('Overdue') ? 'alert' : 'default'} detail={`${count('Overdue')} facture${count('Overdue') > 1 ? 's' : ''}`} />
        <StatCard title="Encaissé ce mois" value={formatMoney(collected)} />
      </div>
      <section className="panel overflow-hidden rounded-xl">
        <ListToolbar filters={([['all', 'Toutes'], ['Draft', 'Brouillons'], ['open', 'À encaisser'], ['Overdue', 'En retard'], ['Paid', 'Payées'], ['Cancelled', 'Annulées']] as Array<[Filter, string]>).map(([key, label]) => ({ key, label, count: count(key) }))} active={filter} onFilter={setFilter} query={query} onQuery={setQuery} placeholder="Numéro, client, devis" />
        {visible.length ? <div className="divide-y divide-slate-100">{visible.map((invoice) => {
          const status = invoiceStatus(invoice)
          const left = invoiceDue(invoice)
          return <DocumentRow key={invoice.id} onClick={() => setSelectedId(invoice.id)} title={invoice.customer?.name ?? 'Client comptoir'} subtitle={`${invoice.status === 'Draft' ? 'Brouillon' : invoice.number} · ${formatDate(invoice.issueDate)}${invoice.quote ? ` · ${invoice.quote.reference}` : ''}`} middle={left && invoice.dueDate ? `Échéance ${formatDate(invoice.dueDate)}` : undefined} alert={status === 'Overdue'} badge={<Badge tone={invoiceStatuses[status][1]}>{invoiceStatuses[status][0]}</Badge>} amount={formatMoney(invoice.totalCents)} note={left && left < invoice.totalCents ? `Reste ${formatMoney(left)}` : undefined} />
        })}</div> : <EmptyState icon={ReceiptText} title={data.invoices.length ? 'Aucune facture dans cette vue' : 'Aucune facture'} text={data.invoices.length ? 'Change de filtre ou de recherche.' : 'Crée ta première facture, ou pars d’un devis accepté.'} />}
      </section>

      {selected ? (
        <Modal title={selected.status === 'Draft' ? 'Brouillon de facture' : `Facture ${selected.number}`} onClose={() => setSelectedId(null)} size="lg">
          <div className="mb-3 flex flex-wrap gap-2">
            {selected.status === 'Draft' ? <>
              <Can do="invoice.update">
                <button type="button" disabled={pending} onClick={() => void act({ title: 'Émettre cette facture ?', message: 'Elle reçoit un numéro définitif, n’est plus modifiable et sort ses articles du stock.', confirmLabel: 'Émettre' }, () => unwrap(issueSalesInvoice({ invoiceId: selected.id })), 'Facture émise.')} className={buttonClass.primary}><Send className="size-4" />Émettre</button>
                <button type="button" onClick={() => setEditing(selected)} className={buttonClass.secondary}><Pencil className="size-4" />Modifier</button>
              </Can>
              <Can do="invoice.delete"><button type="button" disabled={pending} onClick={async () => { if (await act({ title: 'Supprimer ce brouillon ?', message: 'Cette action est définitive.', confirmLabel: 'Supprimer', danger: true }, () => unwrap(deleteSalesInvoice({ invoiceId: selected.id })), 'Brouillon supprimé.')) setSelectedId(null) }} className={buttonClass.secondary}><Trash2 className="size-4" />Supprimer</button></Can>
            </> : null}
            {rest > 0 ? <Can do="invoice.update"><button type="button" onClick={() => setPaying(selected)} className={buttonClass.primary}><Wallet className="size-4" />Encaisser</button></Can> : null}
            <button type="button" onClick={() => printArea('.quote-print-area')} className={buttonClass.secondary}><Printer className="size-4" />Imprimer / PDF</button>
            {isOpen(selected.status) || selected.status === 'Paid' ? <ShareButtons label={late ? 'Relancer' : 'WhatsApp'} customer={selected.customer} subject={`Facture ${selected.number}`} message={`Bonjour${selected.customer ? ` ${selected.customer.name}` : ''},\n${late ? `Sauf erreur de notre part, il reste ${formatMoney(rest)} à régler sur la facture ${selected.number}, échue le ${formatDate(selected.dueDate)}. Merci de votre règlement.` : `Voici votre facture ${selected.number} d’un montant de ${formatMoney(selected.totalCents)}${rest ? `. Reste à payer : ${formatMoney(rest)}${selected.dueDate ? ` avant le ${formatDate(selected.dueDate)}` : ''}` : ', réglée en totalité. Merci'}.`}\n${data.settings.legalName}`} /> : null}
            {isOpen(selected.status) && !selected.paidCents ? <Can do="invoice.update"><button type="button" disabled={pending} onClick={() => void act({ title: 'Annuler cette facture ?', message: `${selected.number} reste dans l’historique et ses articles reviennent en stock.`, confirmLabel: 'Annuler la facture', danger: true }, () => unwrap(cancelSalesInvoice({ invoiceId: selected.id })), 'Facture annulée.')} className={buttonClass.secondary}><XCircle className="size-4" />Annuler</button></Can> : null}
          </div>
          <DocumentPaper settings={data.settings} heading={selected.status === 'Draft' ? 'Brouillon' : 'Facture'} number={selected.status === 'Draft' ? '' : selected.number} dates={[`Date : ${formatDate(selected.issueDate)}`, ...(selected.dueDate ? [`Échéance : ${formatDate(selected.dueDate)}`] : []), ...(selected.quote ? [`Devis : ${selected.quote.reference}`] : [])]} customer={selected.customer} status={<Badge tone={invoiceStatuses[invoiceStatus(selected)][1]}>{invoiceStatuses[invoiceStatus(selected)][0]}</Badge>} lines={selected.lines} totals={{ subtotal: selected.subtotalCents, discount: selected.discountCents, tax: selected.taxCents, total: selected.totalCents }} discountRate={selected.discountRate} taxRate={selected.taxRate} paid={selected.paidCents} notes={selected.notes} terms={selected.dueDate ? `Paiement avant le ${formatDate(selected.dueDate)}.` : 'Paiement à réception de la facture.'} />
          <PaymentList payments={selected.payments} pending={pending} onCancel={canUpdate ? (payment) => void act({ title: 'Annuler ce paiement ?', message: `${formatMoney(payment.amount)} seront retirés du compte et la facture redeviendra à payer.`, confirmLabel: 'Annuler le paiement', danger: true }, () => unwrap(cancelSalesInvoicePayment({ paymentId: payment.id })), 'Paiement annulé.') : undefined} />
        </Modal>
      ) : null}

      {editing ? <DocumentEditor kind="invoice" title={editing === 'new' ? 'Nouvelle facture' : 'Modifier le brouillon'} initial={editing === 'new' ? null : { ...editing, date: editing.dueDate }} customers={data.customers} items={data.items} onClose={() => setEditing(null)} onSave={save} /> : null}
      {paying ? <PaymentModal title="Encaisser" description={`${paying.number} · reste ${formatMoney(invoiceDue(paying))}`} due={invoiceDue(paying)} accounts={data.accounts} submitLabel="Encaisser" onClose={() => setPaying(null)} onSubmit={async (payment) => { const saved = await unwrap(recordSalesInvoicePayment({ ...payment, invoiceId: paying.id })); router.refresh(); return saved }} /> : null}
      {pickingQuote ? (
        <Modal title="Facturer un devis" description="Le devis est recopié dans un brouillon à vérifier avant l’émission." onClose={() => setPickingQuote(false)}>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">{data.quotes.map((quote) => (
            <li key={quote.id} className="flex items-center justify-between gap-3 px-3 py-2"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-950">{quote.customer?.name ?? 'Client libre'}</p><p className="truncate text-xs text-slate-500">{quote.reference} · {quote.title} · {formatMoney(quote.totalCents)}</p></div><button type="button" disabled={pending} onClick={() => void fromQuote(quote.id)} className={buttonClass.secondary}>Facturer</button></li>
          ))}</ul>
        </Modal>
      ) : null}
    </main>
  )
}
