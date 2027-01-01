'use client'

import { Download, Pencil, Plus, Trash2, Truck, Wallet, X, XCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import * as React from 'react'
import { DocumentRow, ListToolbar, PaymentList, PaymentModal, startOfToday } from '~/components/documents'
import { Badge, EmptyState, Field, FormActions, Modal, MoneyInput, OverdraftHint, PageHeader, StatCard, buttonClass, formatDate, inputClass, toDateInput, useAction, useFeedback } from '~/components/ui'
import { Can, useCan, useMoney, useVat } from '~/context/CompanyContext'
import { cancelPurchaseInvoice, cancelPurchaseInvoicePayment, createPurchaseInvoice, deletePurchaseInvoice, recordPurchaseInvoicePayment, updatePurchaseInvoice } from '~/server/actions/purchases'
import type { getPurchasesData } from '~/server/queries/purchases'
import { unwrap } from '~/utils/action'
import { downloadCsv } from '~/utils/csvExport'
import { useUrlIntent } from '~/utils/hooks'
import { suggestedOrder } from '~/utils/stock'

type Data = Awaited<ReturnType<typeof getPurchasesData>>
type Purchase = Data['invoices'][number]
type Status = 'Pending' | 'PartiallyPaid' | 'Overdue' | 'Paid' | 'Cancelled'
type Filter = 'all' | 'open' | 'Overdue' | 'Paid' | 'Cancelled'

const categories = ['Achat stock', 'Loyer', 'Transport', 'Électricité & eau', 'Internet & téléphone', 'Marketing', 'Services', 'Impôts & taxes', 'Autre']
const statuses: Record<Status, [string, 'slate' | 'blue' | 'amber' | 'green' | 'red']> = { Pending: ['À payer', 'blue'], PartiallyPaid: ['Payée en partie', 'amber'], Overdue: ['En retard', 'red'], Paid: ['Payée', 'green'], Cancelled: ['Annulée', 'slate'] }
const isOpen = (row: Purchase) => ['Pending', 'PartiallyPaid', 'Overdue'].includes(row.status)
const dueOf = (row: Purchase) => isOpen(row) ? Math.max(0, row.totalCents - row.paidCents) : 0

function statusOf(row: Purchase): Status {
  if (isOpen(row) && row.dueDate && new Date(row.dueDate) < startOfToday()) return 'Overdue'
  return (row.status === 'Overdue' ? 'Pending' : row.status) as Status
}

export function PurchaseInvoicesView({ data }: { data: Data }) {
  const { formatMoney } = useMoney()
  const router = useRouter()
  const { confirm } = useFeedback()
  const { run, pending } = useAction()
  const canManage = useCan()('finance.manage')
  const [query, setQuery] = React.useState('')
  const [filter, setFilter] = React.useState<Filter>('all')
  const [editing, setEditing] = React.useState<{ invoice: Purchase | null; items?: string[] } | null>(null)
  const [paying, setPaying] = React.useState<Purchase | null>(null)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  useUrlIntent({ onNew: (params) => { if (canManage) setEditing({ invoice: null, items: params.get('items')?.split(',') }) }, onId: setSelectedId, onQuery: setQuery })

  const selected = data.invoices.find((row) => row.id === selectedId) ?? null
  const inFilter = (row: Purchase, key: Filter) => key === 'all' || (key === 'open' ? isOpen(row) : statusOf(row) === key)
  const needle = query.trim().toLowerCase()
  const visible = data.invoices.filter((row) => inFilter(row, filter) && (!needle || [row.vendorName, row.reference, row.category, ...row.lines.map((line) => line.name)].some((value) => value.toLowerCase().includes(needle))))
  const count = (key: Filter) => data.invoices.filter((row) => inFilter(row, key)).length
  const due = (key: Filter) => data.invoices.filter((row) => inFilter(row, key)).reduce((sum, row) => sum + dueOf(row), 0)
  const monthStart = startOfToday(); monthStart.setDate(1)
  const month = data.invoices.filter((row) => row.status !== 'Cancelled' && new Date(row.issueDate) >= monthStart).reduce((sum, row) => sum + row.totalCents, 0)

  async function act(ask: Parameters<typeof confirm>[0], work: () => Promise<unknown>, message: string) {
    if (!await confirm(ask) || !await run(work, message)) return false
    router.refresh()
    return true
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader title="Achats" description="Factures fournisseurs, réception des articles et échéances." actions={<>
        <button type="button" disabled={!visible.length} onClick={() => downloadCsv('achats.csv', visible, [
          { header: 'Date', value: (row) => formatDate(row.issueDate) }, { header: 'Fournisseur', value: (row) => row.vendorName }, { header: 'Référence', value: (row) => row.reference }, { header: 'Catégorie', value: (row) => row.category },
          { header: 'Statut', value: (row) => statuses[statusOf(row)][0] }, { header: 'Montant', value: (row) => row.totalCents }, { header: 'dont TVA', value: (row) => row.taxCents }, { header: 'Reste à payer', value: dueOf },
        ])} className={buttonClass.secondary}><Download className="size-4" />Exporter</button>
        <Can do="finance.manage"><button type="button" onClick={() => setEditing({ invoice: null })} className={buttonClass.primary}><Plus className="size-4" />Nouvel achat</button></Can>
      </>} />
      <div className="stat-grid">
        <StatCard title="Reste à payer" value={formatMoney(due('open'))} detail={`${count('open')} facture${count('open') > 1 ? 's' : ''}`} />
        <StatCard title="En retard" value={formatMoney(due('Overdue'))} tone={count('Overdue') ? 'alert' : 'default'} detail={`${count('Overdue')} facture${count('Overdue') > 1 ? 's' : ''}`} />
        <StatCard title="Achats du mois" value={formatMoney(month)} />
      </div>
      <section className="panel overflow-hidden rounded-xl">
        <ListToolbar filters={([['all', 'Tous'], ['open', 'À payer'], ['Overdue', 'En retard'], ['Paid', 'Payés'], ['Cancelled', 'Annulés']] as Array<[Filter, string]>).map(([key, label]) => ({ key, label, count: count(key) }))} active={filter} onFilter={setFilter} query={query} onQuery={setQuery} placeholder="Fournisseur, référence, article" />
        {visible.length ? <div className="divide-y divide-slate-100">{visible.map((row) => {
          const status = statusOf(row)
          const left = dueOf(row)
          return <DocumentRow key={row.id} onClick={() => setSelectedId(row.id)} title={row.vendorName} subtitle={`${row.reference} · ${formatDate(row.issueDate)} · ${row.lines.length ? `${row.lines.length} article${row.lines.length > 1 ? 's' : ''} reçu${row.lines.length > 1 ? 's' : ''}` : row.category}`} middle={left && row.dueDate ? `Échéance ${formatDate(row.dueDate)}` : undefined} alert={status === 'Overdue'} badge={<Badge tone={statuses[status][1]}>{statuses[status][0]}</Badge>} amount={formatMoney(row.totalCents)} note={left && left < row.totalCents ? `Reste ${formatMoney(left)}` : undefined} />
        })}</div> : <EmptyState icon={Truck} title={data.invoices.length ? 'Aucun achat dans cette vue' : 'Aucun achat'} text={data.invoices.length ? 'Change de filtre ou de recherche.' : 'Enregistre une facture fournisseur : ses articles entrent en stock tout seuls.'} />}
      </section>

      {selected ? (
        <Modal title={selected.vendorName} description={`${selected.reference} · ${selected.category}`} onClose={() => setSelectedId(null)}>
          <div className="mb-3 flex flex-wrap gap-2">
            <Can do="finance.manage">
              {dueOf(selected) ? <button type="button" onClick={() => setPaying(selected)} className={buttonClass.primary}><Wallet className="size-4" />Payer</button> : null}
              {!selected.paidCents && selected.status !== 'Cancelled' ? <>
                <button type="button" onClick={() => setEditing({ invoice: selected })} className={buttonClass.secondary}><Pencil className="size-4" />Modifier</button>
                <button type="button" disabled={pending} onClick={() => void act({ title: 'Annuler cet achat ?', message: `${selected.reference} reste dans l’historique.${selected.lines.length ? ' Les articles reçus ressortent du stock.' : ''}`, confirmLabel: 'Annuler l’achat', danger: true }, () => unwrap(cancelPurchaseInvoice({ invoiceId: selected.id })), 'Achat annulé.')} className={buttonClass.secondary}><XCircle className="size-4" />Annuler</button>
              </> : null}
              {!selected.paidCents ? <button type="button" disabled={pending} onClick={async () => { if (await act({ title: 'Supprimer cet achat ?', message: `${selected.reference} sera supprimé définitivement.${selected.lines.length && selected.status !== 'Cancelled' ? ' Les articles reçus ressortent du stock.' : ''}`, confirmLabel: 'Supprimer', danger: true }, () => unwrap(deletePurchaseInvoice({ invoiceId: selected.id })), 'Achat supprimé.')) setSelectedId(null) }} className={buttonClass.secondary}><Trash2 className="size-4" />Supprimer</button> : null}
            </Can>
          </div>
          <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-4">
            {[['Montant', formatMoney(selected.totalCents)], ['Reste à payer', formatMoney(dueOf(selected))], ['Date', formatDate(selected.issueDate)], ['Échéance', formatDate(selected.dueDate)], ...(selected.taxCents ? [['dont TVA', formatMoney(selected.taxCents)]] : [])].map(([label, value]) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="font-semibold text-slate-950">{value}</dd></div>)}
          </dl>
          {selected.lines.length ? <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">{selected.lines.map((line) => <li key={line.id} className="flex justify-between gap-3 px-3 py-2"><span className="min-w-0 truncate font-medium text-slate-950">{line.name} <span className="font-normal text-slate-500">{line.quantity} × {formatMoney(line.unitCost)}</span></span><span className="shrink-0 font-semibold tabular-nums">{formatMoney(line.totalCents)}</span></li>)}</ul> : null}
          {selected.notes ? <p className="mt-4 whitespace-pre-line text-sm text-slate-600">{selected.notes}</p> : null}
          <PaymentList payments={selected.payments} pending={pending} onCancel={canManage ? (payment) => void act({ title: 'Annuler ce paiement ?', message: `${formatMoney(payment.amount)} reviendront sur le compte et la facture redeviendra à payer.`, confirmLabel: 'Annuler le paiement', danger: true }, () => unwrap(cancelPurchaseInvoicePayment({ paymentId: payment.id })), 'Paiement annulé.') : undefined} />
        </Modal>
      ) : null}
      {editing ? <PurchaseForm {...editing} data={data} onClose={() => setEditing(null)} /> : null}
      {paying ? <PaymentModal title="Payer le fournisseur" description={`${paying.vendorName} · reste ${formatMoney(dueOf(paying))}`} due={dueOf(paying)} accounts={data.accounts} submitLabel="Payer" onClose={() => setPaying(null)} onSubmit={async (payment) => { const saved = await unwrap(recordPurchaseInvoicePayment({ ...payment, invoiceId: paying.id })); router.refresh(); return saved }} /> : null}
    </main>
  )
}

type Line = { itemId: string; quantity: string; unitCost: string }

function PurchaseForm({ invoice, items, data, onClose }: { invoice: Purchase | null; items?: string[]; data: Data; onClose: () => void }) {
  const router = useRouter()
  const { formatMoney } = useMoney()
  const vat = useVat()
  const { run, pending } = useAction()
  const products = new Map(data.products.map((product) => [product.id, product]))
  const toLine = (itemId: string, quantity?: number): Line => ({ itemId, quantity: String(quantity ?? 1), unitCost: String(products.get(itemId)?.cost ?? 0) })
  const [lines, setLines] = React.useState<Line[]>(() => (items ?? []).filter((id) => products.has(id)).map((id) => toLine(id, Math.max(1, suggestedOrder(products.get(id)!)))))
  const [amount, setAmount] = React.useState(invoice ? String(invoice.totalCents) : '')
  const [tax, setTax] = React.useState(String(invoice?.taxCents ?? 0))
  const [paid, setPaid] = React.useState(false)
  const [accountId, setAccountId] = React.useState(data.accounts[0]?.id ?? '')
  const locked = Boolean(invoice?.lines.length)
  const linesTotal = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unitCost) || 0), 0)
  const suppliers = [...new Set(lines.map((line) => products.get(line.itemId)?.supplier).filter(Boolean))]
  const vendorList = React.useId()
  const categoryList = React.useId()

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '').trim()
    const common = { vendorName: text('vendorName'), category: text('category'), amount: Number(amount) || 0, taxAmount: Number(tax) || 0, issueDate: text('issueDate') || undefined, dueDate: text('dueDate') || undefined, notes: text('notes') }
    const saved = await run(() => unwrap(invoice
      ? updatePurchaseInvoice({ ...common, invoiceId: invoice.id, reference: text('reference') || invoice.reference })
      : createPurchaseInvoice({ ...common, reference: text('reference') || undefined, lines: lines.map((line) => ({ itemId: line.itemId, quantity: Math.max(1, Math.round(Number(line.quantity) || 1)), unitCost: Number(line.unitCost) || 0 })), status: paid ? 'Paid' : 'Pending', accountId: paid ? text('accountId') : undefined })),
    invoice ? 'Achat modifié.' : lines.length ? 'Achat enregistré, stock mis à jour.' : 'Achat enregistré.')
    if (!saved) return
    onClose()
    router.refresh()
  }

  return (
    <Modal title={invoice ? `Modifier ${invoice.reference}` : 'Nouvel achat'} onClose={onClose} size="lg">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Fournisseur"><input name="vendorName" required list={vendorList} autoFocus defaultValue={invoice?.vendorName ?? (suppliers.length === 1 ? suppliers[0]! : '')} className={inputClass} /><datalist id={vendorList}>{data.vendors.map((vendor) => <option key={vendor.id} value={vendor.name} />)}</datalist></Field>
        <Field label="Catégorie"><input name="category" required list={categoryList} defaultValue={invoice?.category ?? categories[0]} className={inputClass} /><datalist id={categoryList}>{categories.map((category) => <option key={category} value={category} />)}</datalist></Field>

        {invoice ? null : (
          <fieldset className="sm:col-span-2">
            <legend className="mb-1.5 text-xs font-medium text-slate-500">Articles reçus (facultatif) : ils entrent en stock et mettent à jour le prix d’achat</legend>
            {lines.length ? <div className="mb-2 divide-y divide-slate-100 rounded-lg border border-slate-200">{lines.map((line, index) => {
              const patch = (change: Partial<Line>) => setLines((current) => current.map((entry, at) => at === index ? { ...entry, ...change } : entry))
              return (
                <div key={line.itemId} className="grid grid-cols-[4.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 p-2 sm:grid-cols-[minmax(0,1fr)_4.5rem_9rem_7.5rem_2rem]">
                  <p className="col-span-3 min-w-0 truncate text-sm font-medium text-slate-950 sm:col-span-1">{products.get(line.itemId)?.name} <span className="font-normal text-slate-500">({products.get(line.itemId)?.stock ?? 0} en stock)</span></p>
                  <input type="number" min="1" step="1" required value={line.quantity} onChange={(event) => patch({ quantity: event.target.value })} aria-label="Quantité reçue" className={inputClass} />
                  <MoneyInput value={line.unitCost} onChange={(unitCost) => patch({ unitCost })} aria-label="Prix d’achat unitaire" />
                  <p className="hidden text-right text-sm font-semibold tabular-nums sm:block">{formatMoney((Number(line.quantity) || 0) * (Number(line.unitCost) || 0))}</p>
                  <button type="button" onClick={() => setLines((current) => current.filter((_, at) => at !== index))} className={buttonClass.icon} aria-label="Retirer l’article"><X className="size-3.5" /></button>
                </div>
              )
            })}</div> : null}
            <select value="" onChange={(event) => setLines((current) => [...current, toLine(event.target.value)])} aria-label="Ajouter un article reçu" className={inputClass}>
              <option value="">+ Ajouter un article…</option>
              {data.products.filter((product) => !lines.some((line) => line.itemId === product.id)).map((product) => <option key={product.id} value={product.id}>{product.name} ({product.stock ?? 0} en stock)</option>)}
            </select>
          </fieldset>
        )}

        {lines.length || locked
          ? <div className="rounded-lg bg-slate-50 px-3 py-2"><p className="text-xs text-slate-500">Total de la facture</p><p className="font-semibold tabular-nums text-slate-950">{formatMoney(locked ? invoice!.totalCents : linesTotal + (Number(tax) || 0))}</p></div>
          : <Field label="Montant total payé au fournisseur"><MoneyInput value={amount} onChange={setAmount} required /></Field>}
        {vat.enabled && !locked ? <Field label="TVA récupérable" hint={lines.length ? 'S’ajoute aux prix d’achat hors taxe.' : 'Comprise dans le montant total.'}><MoneyInput value={tax} onChange={setTax} /></Field> : null}
        <Field label="N° de la facture fournisseur"><input name="reference" defaultValue={invoice?.reference ?? ''} placeholder="Automatique si vide" className={inputClass} /></Field>
        <Field label="Date"><input name="issueDate" type="date" defaultValue={toDateInput(invoice?.issueDate ?? new Date())} className={inputClass} /></Field>
        {invoice ? null : <Field label="Paiement"><select value={paid ? 'paid' : 'later'} onChange={(event) => setPaid(event.target.value === 'paid')} className={inputClass}><option value="later">À payer plus tard</option><option value="paid">Déjà payé en totalité</option></select></Field>}
        {paid ? <Field label="Payé depuis"><select name="accountId" value={accountId} onChange={(event) => setAccountId(event.target.value)} className={inputClass}>{data.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></Field>
          : <Field label="À payer avant le"><input name="dueDate" type="date" defaultValue={toDateInput(invoice?.dueDate)} className={inputClass} /></Field>}
        {paid ? <OverdraftHint balance={data.accounts.find((account) => account.id === accountId)?.balance} amount={lines.length ? linesTotal + (Number(tax) || 0) : Number(amount) || 0} className="sm:col-span-2" /> : null}
        <Field label="Note (facultatif)" className="sm:col-span-2"><input name="notes" defaultValue={invoice?.notes ?? ''} className={inputClass} /></Field>
        <div className="sm:col-span-2"><FormActions onCancel={onClose} pending={pending} submitLabel={invoice ? 'Enregistrer' : 'Enregistrer l’achat'} /></div>
      </form>
    </Modal>
  )
}
