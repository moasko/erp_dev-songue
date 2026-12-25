'use client'

import { Check, Copy, FileText, Pencil, Plus, Printer, ReceiptText, Send, Settings, Trash2, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import * as React from 'react'
import { DocumentEditor, DocumentPaper, DocumentRow, ListToolbar, ShareButtons, startOfToday, type DocumentPayload } from '~/components/documents'
import { Badge, EmptyState, Field, FormActions, Modal, PageHeader, StatCard, buttonClass, formatDate, inputClass, useAction, useFeedback } from '~/components/ui'
import { Can, useMoney } from '~/context/CompanyContext'
import { createInvoiceFromQuote } from '~/server/actions/invoices'
import { createQuote, deleteQuote, saveQuoteSettings, updateQuote, updateQuoteStatus } from '~/server/actions/quotes'
import type { getQuoteData } from '~/server/queries/sales'
import { unwrap } from '~/utils/action'
import { computeDocumentTotals } from '~/utils/documents'
import { useUrlIntent } from '~/utils/hooks'
import { printArea } from '~/utils/print'

type Data = Awaited<ReturnType<typeof getQuoteData>>
type Quote = Data['quotes'][number]
type Status = 'Draft' | 'Sent' | 'Accepted' | 'Rejected' | 'Expired'
type Filter = 'all' | Status

const statuses: Record<Status, [string, 'slate' | 'blue' | 'green' | 'red' | 'amber']> = { Draft: ['Brouillon', 'slate'], Sent: ['Envoyé', 'blue'], Accepted: ['Accepté', 'green'], Rejected: ['Refusé', 'red'], Expired: ['Expiré', 'amber'] }

// Un devis envoyé dont la date est passée est expiré, sans action à faire.
function statusOf(quote: Pick<Quote, 'status' | 'validUntil'>): Status {
  return quote.status === 'Sent' && new Date(quote.validUntil) < startOfToday() ? 'Expired' : quote.status as Status
}

export function QuotesView({ data }: { data: Data }) {
  const { formatMoney } = useMoney()
  const router = useRouter()
  const { confirm } = useFeedback()
  const { run, pending } = useAction()
  const [query, setQuery] = React.useState('')
  const [filter, setFilter] = React.useState<Filter>('all')
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [editor, setEditor] = React.useState<{ quote: Quote | null; copy?: boolean } | null>(null)
  const [settings, setSettings] = React.useState(false)
  useUrlIntent({ onNew: () => setEditor({ quote: null }), onId: setSelectedId, onQuery: setQuery })

  const selected = data.quotes.find((quote) => quote.id === selectedId) ?? null
  const count = (status: Status) => data.quotes.filter((quote) => statusOf(quote) === status).length
  const sum = (status: Status) => data.quotes.filter((quote) => statusOf(quote) === status).reduce((total, quote) => total + quote.totalCents, 0)
  const toInvoice = data.quotes.filter((quote) => quote.status === 'Accepted' && !quote.invoices.length)
  const needle = query.trim().toLowerCase()
  const visible = data.quotes.filter((quote) => (filter === 'all' || statusOf(quote) === filter) && (!needle || [quote.reference, quote.customer?.name, quote.title].some((value) => value?.toLowerCase().includes(needle))))

  async function save(payload: DocumentPayload, finalize: boolean) {
    const { date, customerPhone, ...rest } = payload
    const body = { ...rest, validUntil: date }
    const editing = editor?.quote && !editor.copy ? editor.quote : null
    const quote = await unwrap(editing ? updateQuote({ ...body, quoteId: editing.id }) : createQuote({ ...body, customerPhone }))
    if (finalize) await unwrap(updateQuoteStatus({ quoteId: quote.id, status: 'Sent' }))
    setEditor(null)
    setSelectedId(quote.id)
    router.refresh()
  }

  async function setStatus(quote: Quote, status: Status, message: string) {
    if (await run(() => unwrap(updateQuoteStatus({ quoteId: quote.id, status })), message)) router.refresh()
  }

  async function invoice(quote: Quote) {
    const created = await run(() => unwrap(createInvoiceFromQuote({ quoteId: quote.id })), 'Brouillon de facture créé.')
    if (created) router.push(`/invoices?id=${created.id}`)
  }

  async function remove(quote: Quote) {
    if (!await confirm({ title: `Supprimer ${quote.reference} ?`, message: 'Cette action est définitive.', confirmLabel: 'Supprimer', danger: true })) return
    if (!await run(() => unwrap(deleteQuote({ quoteId: quote.id })), 'Devis supprimé.')) return
    setSelectedId(null)
    router.refresh()
  }

  const status = selected ? statusOf(selected) : null
  const open = status === 'Draft' || status === 'Sent' || status === 'Expired'
  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader title="Devis" description="Propose un prix, puis transforme l’accord en facture." actions={<>
        {data.canConfigure ? <button type="button" onClick={() => setSettings(true)} className={buttonClass.secondary}><Settings className="size-4" />Modèle</button> : null}
        <Can do="invoice.create"><button type="button" onClick={() => setEditor({ quote: null })} className={buttonClass.primary}><Plus className="size-4" />Nouveau devis</button></Can>
      </>} />
      <div className="stat-grid">
        <StatCard title="En attente de réponse" value={formatMoney(sum('Sent'))} detail={`${count('Sent')} devis envoyé${count('Sent') > 1 ? 's' : ''}`} />
        <StatCard title="À facturer" value={formatMoney(toInvoice.reduce((total, quote) => total + quote.totalCents, 0))} detail={`${toInvoice.length} devis accepté${toInvoice.length > 1 ? 's' : ''}`} />
        <StatCard title="Brouillons" value={String(count('Draft'))} />
      </div>
      <section className="panel overflow-hidden rounded-xl">
        <ListToolbar filters={[{ key: 'all' as Filter, label: 'Tous', count: data.quotes.length }, ...(Object.keys(statuses) as Status[]).map((key) => ({ key: key as Filter, label: statuses[key][0], count: count(key) }))]} active={filter} onFilter={setFilter} query={query} onQuery={setQuery} placeholder="Numéro, client, objet" />
        {visible.length ? <div className="divide-y divide-slate-100">{visible.map((quote) => {
          const [label, tone] = statuses[statusOf(quote)]
          return <DocumentRow key={quote.id} onClick={() => setSelectedId(quote.id)} title={quote.customer?.name ?? 'Client libre'} subtitle={`${quote.reference} · ${quote.title}`} middle={`Valable jusqu’au ${formatDate(quote.validUntil)}`} badge={<Badge tone={tone}>{quote.invoices.length ? 'Facturé' : label}</Badge>} amount={formatMoney(quote.totalCents)} />
        })}</div> : <EmptyState icon={FileText} title={data.quotes.length ? 'Aucun devis dans cette vue' : 'Aucun devis'} text={data.quotes.length ? 'Change de filtre ou de recherche.' : 'Crée ton premier devis : il se transforme en facture en un clic.'} />}
      </section>

      {selected && status ? (
        <Modal title={`Devis ${selected.reference}`} size="lg" onClose={() => setSelectedId(null)}>
          <div className="mb-3 flex flex-wrap gap-2">
            {status !== 'Rejected' && !selected.invoices.length ? <Can do="invoice.create"><button type="button" disabled={pending} onClick={() => void invoice(selected)} className={status === 'Draft' ? buttonClass.secondary : buttonClass.primary}><ReceiptText className="size-4" />Facturer</button></Can> : null}
            {selected.invoices.length ? <Link href={`/invoices?id=${selected.invoices[0].id}`} className={buttonClass.secondary}><ReceiptText className="size-4" />Voir la facture</Link> : null}
            {status === 'Draft' ? <Can do="invoice.update"><button type="button" disabled={pending} onClick={() => void setStatus(selected, 'Sent', 'Devis marqué comme envoyé.')} className={buttonClass.primary}><Send className="size-4" />Marquer envoyé</button></Can> : null}
            {status === 'Sent' || status === 'Expired' ? <Can do="invoice.update"><button type="button" disabled={pending} onClick={() => void setStatus(selected, 'Accepted', 'Devis accepté.')} className={buttonClass.secondary}><Check className="size-4" />Accepté</button><button type="button" disabled={pending} onClick={() => void setStatus(selected, 'Rejected', 'Devis refusé.')} className={buttonClass.secondary}><X className="size-4" />Refusé</button></Can> : null}
            {!open && !selected.invoices.length ? <Can do="invoice.update"><button type="button" disabled={pending} onClick={() => void setStatus(selected, 'Sent', 'Devis rouvert.')} className={buttonClass.secondary}>Rouvrir</button></Can> : null}
            <button type="button" onClick={() => printArea('.quote-print-area')} className={buttonClass.secondary}><Printer className="size-4" />Imprimer / PDF</button>
            <ShareButtons customer={selected.customer} subject={`Devis ${selected.reference}`} message={`Bonjour${selected.customer ? ` ${selected.customer.name}` : ''},\nVoici notre devis ${selected.reference} « ${selected.title} » d’un montant de ${formatMoney(selected.totalCents)}, valable jusqu’au ${formatDate(selected.validUntil)}.\n${data.settings.legalName}`} />
            {open ? <Can do="invoice.update"><button type="button" onClick={() => setEditor({ quote: selected })} className={buttonClass.secondary}><Pencil className="size-4" />Modifier</button></Can> : null}
            <Can do="invoice.create"><button type="button" onClick={() => setEditor({ quote: selected, copy: true })} className={buttonClass.secondary}><Copy className="size-4" />Dupliquer</button></Can>
            {status !== 'Accepted' && !selected.invoices.length ? <Can do="invoice.delete"><button type="button" disabled={pending} onClick={() => void remove(selected)} className={buttonClass.secondary}><Trash2 className="size-4" />Supprimer</button></Can> : null}
          </div>
          <DocumentPaper settings={data.settings} heading="Devis" number={selected.reference} dates={[`Émis le ${formatDate(selected.issueDate)}`, `Valable jusqu’au ${formatDate(selected.validUntil)}`]} customer={selected.customer} subject={selected.title} lines={selected.lines} totals={computeDocumentTotals(selected.lines, selected.discountRate, selected.taxRate)} discountRate={selected.discountRate} taxRate={selected.taxRate} notes={selected.notes} terms={selected.terms || data.settings.paymentTerms} />
        </Modal>
      ) : null}

      {editor ? <DocumentEditor kind="quote" title={editor.quote && !editor.copy ? `Modifier ${editor.quote.reference}` : 'Nouveau devis'} initial={editor.quote ? { ...editor.quote, date: editor.copy ? null : editor.quote.validUntil } : null} customers={data.customers} items={data.items} defaultTerms={data.settings.paymentTerms} onClose={() => setEditor(null)} onSave={save} /> : null}

      {settings ? (
        <Modal title="Modèle des devis et factures" size="sm" onClose={() => setSettings(false)}>
          <form className="grid gap-3" onSubmit={async (event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            if (!await run(() => unwrap(saveQuoteSettings({ accentColor: String(form.get('accentColor')), paymentTerms: String(form.get('paymentTerms')), footerNote: String(form.get('footerNote')) })), 'Modèle enregistré.')) return
            setSettings(false)
            router.refresh()
          }}>
            <p className="text-sm text-slate-500">Le logo, l’adresse et le NCC viennent de <Link href="/settings?tab=company" className="font-medium text-primary-ink underline">la fiche entreprise</Link>.</p>
            <Field label="Couleur"><input name="accentColor" type="color" defaultValue={data.settings.accentColor} className="h-10 w-full rounded-lg border border-slate-300 bg-surface p-1" /></Field>
            <Field label="Conditions des devis"><textarea name="paymentTerms" rows={3} defaultValue={data.settings.paymentTerms} className={inputClass} /></Field>
            <Field label="Pied de page"><textarea name="footerNote" rows={2} defaultValue={data.settings.footerNote} className={inputClass} /></Field>
            <FormActions onCancel={() => setSettings(false)} pending={pending} />
          </form>
        </Modal>
      ) : null}
    </main>
  )
}
