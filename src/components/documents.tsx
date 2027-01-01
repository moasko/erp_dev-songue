'use client'

import { Mail, MessageCircle, Plus, Send, Trash2, Wallet, X } from 'lucide-react'
import * as React from 'react'
import { useMoney, useVat } from '~/context/CompanyContext'
import type { DocumentSettings } from '~/server/queries/sales'
import { computeDocumentTotals } from '~/utils/documents'
import { Badge, EmptyState, Field, FormActions, Modal, MoneyInput, OverdraftHint, buttonClass, formatDate, inputClass, toDateInput, useAction } from './ui'

// Briques communes aux devis, aux factures et aux achats.

export const methodLabels: Record<string, string> = { Cash: 'Espèces', MobileMoney: 'Mobile money', Card: 'Carte', BankTransfer: 'Virement', Cheque: 'Chèque' }

export type DocumentLine = { itemId: string | null; description: string; quantity: number; unitPrice: number }
type ItemOption = { id: string; name: string; sku: string; price: number; stock: number | null }
type Option = { id: string; name: string }

export function inDays(days: number) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return toDateInput(date)
}

export function startOfToday() {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  return date
}

export type DocumentPayload = {
  customerId?: string
  customerName?: string
  customerPhone?: string
  title: string
  date: string
  discountRate: number
  taxRate: number
  notes: string
  terms: string
  lines: Array<{ itemId?: string; description: string; quantity: number; unitPrice: number }>
}

type EditorLine = { key: number; itemId: string; description: string; quantity: string; unitPrice: string }

export function DocumentEditor({ kind, title, initial, customers, items, defaultTerms = '', onClose, onSave }: {
  kind: 'quote' | 'invoice'
  title: string
  initial?: { customerId: string | null; title?: string; date: Date | string | null; discountRate: number; taxRate: number; notes: string | null; terms?: string | null; lines: DocumentLine[] } | null
  customers: Option[]
  items: ItemOption[]
  defaultTerms?: string
  onClose: () => void
  // finalize : émettre la facture ou marquer le devis comme envoyé.
  onSave: (payload: DocumentPayload, finalize: boolean) => Promise<unknown>
}) {
  const { formatMoney } = useMoney()
  const vat = useVat()
  const { run, pending } = useAction()
  const invoice = kind === 'invoice'
  const nextKey = React.useRef(1)
  const newLine = (line?: DocumentLine): EditorLine => ({ key: nextKey.current++, itemId: line?.itemId ?? '', description: line?.description ?? '', quantity: String(line?.quantity ?? 1), unitPrice: line ? String(line.unitPrice) : '' })
  const [customerId, setCustomerId] = React.useState(initial?.customerId ?? '')
  const [discountRate, setDiscountRate] = React.useState(String(initial?.discountRate ?? 0))
  const [taxRate, setTaxRate] = React.useState(String(initial?.taxRate ?? vat.defaultRate))
  const [lines, setLines] = React.useState<EditorLine[]>(() => initial?.lines.length ? initial.lines.map(newLine) : [newLine()])

  const parsed = lines.map((line) => ({ quantity: Math.max(1, Math.round(Number(line.quantity) || 1)), unitPrice: Math.max(0, Number(line.unitPrice) || 0) }))
  const totals = computeDocumentTotals(parsed, Number(discountRate) || 0, Number(taxRate) || 0)
  const update = (key: number, patch: Partial<EditorLine>) => setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line))

  // Un nom d'article reconnu remplit le prix et relie la ligne au stock.
  function describe(key: number, description: string) {
    const item = items.find((candidate) => candidate.name.toLowerCase() === description.trim().toLowerCase())
    update(key, item ? { itemId: item.id, description: item.name, unitPrice: String(item.price) } : { itemId: '', description })
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const finalize = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'finalize'
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '').trim()
    const filled = lines.map((line, index) => ({ itemId: line.itemId || undefined, description: line.description.trim(), ...parsed[index] })).filter((line) => line.description)
    await run(async () => {
      if (!filled.length) throw new Error('Ajoute au moins une ligne avec une description.')
      const isNew = customerId === '__new'
      await onSave({
        customerId: customerId && !isNew ? customerId : undefined, customerName: isNew ? text('customerName') : undefined, customerPhone: isNew ? text('customerPhone') : undefined,
        title: text('title'), date: text('date'), discountRate: Number(discountRate) || 0, taxRate: Number(taxRate) || 0, notes: text('notes'), terms: text('terms'), lines: filled,
      }, finalize)
    })
  }

  const listId = React.useId()
  return (
    <Modal title={title} onClose={onClose} size="lg">
      <form onSubmit={submit}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Client">
            <select value={customerId} onChange={(event) => setCustomerId(event.target.value)} required={!invoice} className={inputClass}>
              <option value="">{invoice ? 'Client comptoir (sans nom)' : 'Choisir un client'}</option>
              <option value="__new">+ Nouveau client…</option>
              {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
            </select>
          </Field>
          <Field label={invoice ? 'À payer avant le' : 'Valable jusqu’au'}><input name="date" type="date" required={!invoice} defaultValue={toDateInput(initial?.date) || inDays(30)} className={inputClass} /></Field>
          {customerId === '__new' ? (
            <>
              <Field label="Nom du client"><input name="customerName" required autoFocus className={inputClass} /></Field>
              <Field label="Téléphone (facultatif)"><input name="customerPhone" type="tel" className={inputClass} /></Field>
            </>
          ) : null}
          {invoice ? null : <Field label="Objet" className="sm:col-span-2"><input name="title" required defaultValue={initial?.title ?? ''} placeholder="Ex. Création du site web" className={inputClass} /></Field>}
        </div>

        <fieldset className="mt-4">
          <legend className="mb-1.5 text-xs font-medium text-slate-500">Articles et prestations</legend>
          <datalist id={listId}>{items.map((item) => <option key={item.id} value={item.name}>{formatMoney(item.price)}{item.stock === null ? '' : ` · ${item.stock} en stock`}</option>)}</datalist>
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {lines.map((line, index) => {
              const item = items.find((candidate) => candidate.id === line.itemId)
              const short = invoice && item && item.stock !== null && parsed[index].quantity > item.stock
              return (
                <div key={line.key} className="grid grid-cols-[4.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 p-2 sm:grid-cols-[minmax(0,1fr)_4.5rem_9rem_7.5rem_2rem]">
                  <div className="col-span-3 min-w-0 sm:col-span-1">
                    <input list={listId} value={line.description} onChange={(event) => describe(line.key, event.target.value)} placeholder="Choisis un article ou écris une ligne" aria-label="Description" className={inputClass} />
                  </div>
                  <input type="number" min="1" step="1" value={line.quantity} onChange={(event) => update(line.key, { quantity: event.target.value })} aria-label="Quantité" className={inputClass} />
                  <MoneyInput value={line.unitPrice} onChange={(value) => update(line.key, { unitPrice: value })} aria-label="Prix unitaire" />
                  <p className="hidden text-right text-sm font-semibold tabular-nums text-slate-950 sm:block">{formatMoney(parsed[index].quantity * parsed[index].unitPrice)}</p>
                  <button type="button" onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))} disabled={lines.length === 1} className={buttonClass.icon} aria-label="Retirer la ligne"><X className="size-3.5" /></button>
                  {short ? <p className="col-span-full text-xs font-medium text-rose-600">Seulement {item.stock} en stock : la facture ne pourra pas être émise.</p> : null}
                </div>
              )
            })}
          </div>
          <button type="button" onClick={() => setLines((current) => [...current, newLine()])} className={`${buttonClass.secondary} mt-2`}><Plus className="size-4" />Ajouter une ligne</button>
        </fieldset>

        <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="grid grid-cols-2 content-start gap-3">
            <Field label="Remise (%)"><input type="number" min="0" max="100" step="0.01" value={discountRate} onChange={(event) => setDiscountRate(event.target.value)} className={inputClass} /></Field>
            {vat.enabled || Number(taxRate) > 0 ? <Field label="TVA (%)" hint={vat.enabled ? undefined : 'Ton régime fiscal ne facture pas de TVA.'}><input type="number" min="0" max="100" step="0.01" value={taxRate} onChange={(event) => setTaxRate(event.target.value)} className={inputClass} /></Field> : null}
            <Field label="Note au client (facultatif)" className="col-span-2"><textarea name="notes" rows={2} defaultValue={initial?.notes ?? ''} className={inputClass} /></Field>
            {invoice ? null : <Field label="Conditions" className="col-span-2"><textarea name="terms" rows={2} defaultValue={initial?.terms ?? defaultTerms} className={inputClass} /></Field>}
          </div>
          <div className="self-start rounded-lg bg-slate-50 p-3 text-sm"><TotalRows totals={totals} discountRate={Number(discountRate) || 0} taxRate={Number(taxRate) || 0} /></div>
        </div>

        <div className="mt-4 flex flex-col-reverse gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className={buttonClass.secondary}>Fermer</button>
          <button type="submit" value="draft" disabled={pending} className={buttonClass.secondary}>Enregistrer le brouillon</button>
          <button type="submit" value="finalize" disabled={pending || totals.total <= 0} className={buttonClass.primary}><Send className="size-4" />{invoice ? 'Émettre la facture' : 'Enregistrer et envoyer'}</button>
        </div>
      </form>
    </Modal>
  )
}

function AmountRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <div className={`flex items-center justify-between gap-4 ${strong ? 'text-base font-semibold text-slate-950' : 'text-slate-600'}`}><span>{label}</span><span className="tabular-nums">{value}</span></div>
}

function TotalRows({ totals, discountRate, taxRate }: { totals: { subtotal: number; discount: number; tax: number; total: number }; discountRate: number; taxRate: number }) {
  const { formatMoney } = useMoney()
  return (
    <div className="space-y-1.5">
      {totals.discount || totals.tax ? <AmountRow label={totals.tax && !totals.discount ? 'Total HT' : 'Sous-total'} value={formatMoney(totals.subtotal)} /> : null}
      {totals.discount ? <AmountRow label={`Remise (${discountRate} %)`} value={`− ${formatMoney(totals.discount)}`} /> : null}
      {totals.tax ? <AmountRow label={`TVA (${taxRate} %)`} value={formatMoney(totals.tax)} /> : null}
      <div className={totals.discount || totals.tax ? 'border-t border-slate-200 pt-1.5' : ''}><AmountRow label={totals.tax ? 'Total TTC' : 'Total'} value={formatMoney(totals.total)} strong /></div>
    </div>
  )
}

// La feuille imprimée, identique pour un devis et une facture.
export function DocumentPaper({ settings, heading, number, dates, customer, subject, status, lines, totals, discountRate, taxRate, paid = 0, notes, terms }: {
  settings: DocumentSettings
  heading: string
  number: string
  dates: string[]
  customer: { name: string; address: string | null; city: string | null; phone: string | null; taxId: string | null } | null
  subject?: string
  status?: React.ReactNode
  lines: Array<DocumentLine & { id: string; totalCents: number }>
  totals: { subtotal: number; discount: number; tax: number; total: number }
  discountRate: number
  taxRate: number
  paid?: number
  notes: string | null
  terms: string
}) {
  const { formatMoney } = useMoney()
  return (
    <div className="quote-print-area overflow-hidden rounded-lg border border-slate-200 bg-surface text-slate-950">
      <div className="p-4 sm:p-6" style={{ borderTop: `6px solid ${settings.accentColor}` }}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            {settings.logoUrl ? <img src={settings.logoUrl} alt="" className="mb-2 h-12 max-w-36 object-contain" /> : null}
            <h2 className="text-lg font-semibold">{settings.legalName}</h2>
            {settings.address ? <p className="mt-0.5 whitespace-pre-line text-xs text-slate-500">{settings.address}</p> : null}
            <p className="mt-0.5 text-xs text-slate-500">{[settings.phone, settings.email].filter(Boolean).join(' · ')}</p>
            {settings.taxId ? <p className="mt-0.5 text-xs text-slate-500">NCC / RCCM : {settings.taxId}</p> : null}
          </div>
          <div className="shrink-0 text-right">
            <p className="text-xl font-bold uppercase">{heading}</p>
            {number ? <p className="mt-0.5 text-sm font-semibold text-slate-500">{number}</p> : null}
            <div className="mt-2 text-xs text-slate-500">{dates.map((date) => <p key={date}>{date}</p>)}</div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4 border-y border-slate-200 py-3 text-sm">
          <div>
            <p className="text-xs font-medium text-slate-500">Client</p>
            <p className="mt-0.5 font-semibold">{customer?.name ?? 'Client comptoir'}</p>
            {customer?.address || customer?.city ? <p className="text-xs text-slate-500">{[customer.address, customer.city].filter(Boolean).join(', ')}</p> : null}
            {customer?.phone ? <p className="text-xs text-slate-500">{customer.phone}</p> : null}
            {customer?.taxId ? <p className="text-xs text-slate-500">NCC / RCCM : {customer.taxId}</p> : null}
          </div>
          <div className="text-right">
            {subject ? <><p className="text-xs font-medium text-slate-500">Objet</p><p className="mt-0.5 font-semibold">{subject}</p></> : null}
            {status ? <div className="mt-1">{status}</div> : null}
          </div>
        </div>

        <table className="mt-4 w-full text-left text-sm">
          <thead><tr className="border-b border-slate-200 text-xs text-slate-500"><th className="py-1.5 font-medium">Description</th><th className="px-2 py-1.5 text-right font-medium">Qté</th><th className="hidden px-2 py-1.5 text-right font-medium sm:table-cell print:table-cell">Prix</th><th className="py-1.5 text-right font-medium">Total</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {lines.length ? lines.map((line) => (
              <tr key={line.id}><td className="py-2 font-medium">{line.description}</td><td className="px-2 py-2 text-right">{line.quantity}</td><td className="hidden whitespace-nowrap px-2 py-2 text-right sm:table-cell print:table-cell">{formatMoney(line.unitPrice)}</td><td className="whitespace-nowrap py-2 text-right font-semibold">{formatMoney(line.totalCents)}</td></tr>
            )) : <tr><td colSpan={4} className="py-2 text-slate-500">Document sans détail de lignes.</td></tr>}
          </tbody>
        </table>

        <div className="mt-4 flex justify-end">
          <div className="w-full max-w-xs text-sm">
            <TotalRows totals={totals} discountRate={discountRate} taxRate={taxRate} />
            {paid ? <div className="mt-1.5 space-y-1.5"><AmountRow label="Déjà payé" value={`− ${formatMoney(paid)}`} /><AmountRow label="Reste à payer" value={formatMoney(Math.max(0, totals.total - paid))} strong /></div> : null}
          </div>
        </div>

        {notes ? <p className="mt-4 whitespace-pre-line rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{notes}</p> : null}
        <div className="mt-4 space-y-1 border-t border-slate-200 pt-3 text-xs text-slate-500">
          <p className="whitespace-pre-line">{terms}</p>
          <p className="whitespace-pre-line">{settings.footerNote}</p>
        </div>
      </div>
    </div>
  )
}

// Numéro au format attendu par WhatsApp. En Côte d'Ivoire, les dix chiffres
// locaux se gardent tels quels derrière l'indicatif 225.
export function whatsappNumber(phone: string | null | undefined) {
  const digits = (phone ?? '').replace(/\D/g, '').replace(/^00/, '')
  return digits.length === 10 && digits.startsWith('0') ? `225${digits}` : digits
}

// Ouvre WhatsApp ou la messagerie avec un message prêt : c'est l'utilisateur
// qui l'envoie, et qui joint le PDF s'il le souhaite.
export function ShareButtons({ customer, subject, message, label = 'WhatsApp' }: { customer: { phone: string | null; email: string | null } | null; subject: string; message: string; label?: string }) {
  return (
    <>
      <a href={`https://wa.me/${whatsappNumber(customer?.phone)}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className={buttonClass.secondary}><MessageCircle className="size-4" />{label}</a>
      {customer?.email ? <a href={`mailto:${customer.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`} className={buttonClass.secondary}><Mail className="size-4" />E-mail</a> : null}
    </>
  )
}

export type PaymentInput = { accountId: string; amount: number; method: 'Cash'; date?: string; reference: string }

const methodAccountTypes: Record<string, string[]> = { Cash: ['Cash'], MobileMoney: ['MobileMoney'], Card: ['CreditCard', 'Checking'], BankTransfer: ['Checking', 'Savings'], Cheque: ['Checking', 'Savings'] }

export function PaymentModal({ title, description, due, accounts, submitLabel, onClose, onSubmit }: {
  title: string
  description: string
  due: number
  // balance : fourni pour une sortie d'argent, afin de prévenir d'un découvert.
  accounts: Array<{ id: string; name: string; type: string; balance?: number }>
  submitLabel: string
  onClose: () => void
  onSubmit: (payment: PaymentInput) => Promise<unknown>
}) {
  const { run, pending } = useAction()
  const accountFor = (method: string) => accounts.find((account) => methodAccountTypes[method].includes(account.type))?.id ?? accounts[0]?.id ?? ''
  const [method, setMethod] = React.useState('Cash')
  const [accountId, setAccountId] = React.useState(() => accountFor('Cash'))
  const [amount, setAmount] = React.useState(String(due))
  if (!accounts.length) return <Modal title={title} onClose={onClose} size="sm"><EmptyState icon={Wallet} title="Aucun compte actif" text="Crée d’abord une caisse ou un compte dans Trésorerie > Comptes." /></Modal>
  return (
    <Modal title={title} description={description} onClose={onClose} size="sm">
      <form onSubmit={async (event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const saved = await run(() => onSubmit({ accountId, amount: Number(form.get('amount')), method: method as 'Cash', date: String(form.get('date') || '') || undefined, reference: String(form.get('reference') ?? '') }), 'Paiement enregistré.')
        if (saved) onClose()
      }} className="grid gap-3">
        <Field label="Montant"><MoneyInput name="amount" defaultValue={due} onChange={setAmount} required autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Moyen de paiement"><select value={method} onChange={(event) => { setMethod(event.target.value); setAccountId(accountFor(event.target.value)) }} className={inputClass}>{Object.entries(methodLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <Field label="Compte"><select value={accountId} onChange={(event) => setAccountId(event.target.value)} required className={inputClass}>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></Field>
          <Field label="Date"><input name="date" type="date" defaultValue={toDateInput(new Date())} className={inputClass} /></Field>
          <Field label="N° de transaction"><input name="reference" placeholder="Facultatif" className={inputClass} /></Field>
        </div>
        <OverdraftHint balance={accounts.find((account) => account.id === accountId)?.balance} amount={Number(amount) || 0} />
        <FormActions onCancel={onClose} pending={pending} submitLabel={submitLabel} />
      </form>
    </Modal>
  )
}

export function PaymentList({ payments, onCancel, pending }: { payments: Array<{ id: string; amount: number; date: Date | string; method: string; reference: string | null; account: { name: string } }>; onCancel?: (payment: { id: string; amount: number }) => void; pending: boolean }) {
  const { formatMoney } = useMoney()
  if (!payments.length) return null
  return (
    <section className="mt-4 rounded-lg border border-slate-200">
      <h3 className="border-b border-slate-200 px-3 py-2 text-sm font-semibold text-slate-950">Paiements</h3>
      <ul className="divide-y divide-slate-100">
        {payments.map((payment) => (
          <li key={payment.id} className="flex items-center gap-3 px-3 py-2 text-sm">
            <div className="min-w-0 flex-1"><p className="truncate font-medium text-slate-950">{methodLabels[payment.method] ?? payment.method} · {payment.account.name}</p><p className="truncate text-xs text-slate-500">{formatDate(payment.date)}{payment.reference ? ` · ${payment.reference}` : ''}</p></div>
            <p className="shrink-0 font-semibold tabular-nums text-slate-950">{formatMoney(payment.amount)}</p>
            {onCancel ? <button type="button" disabled={pending} onClick={() => onCancel(payment)} className={buttonClass.iconDanger} aria-label="Annuler ce paiement" title="Annuler ce paiement"><Trash2 className="size-3.5" /></button> : null}
          </li>
        ))}
      </ul>
    </section>
  )
}

// Barre commune aux listes : filtres à gauche, recherche à droite.
export function ListToolbar<Key extends string>({ filters, active, onFilter, query, onQuery, placeholder }: { filters: Array<{ key: Key; label: string; count?: number }>; active: Key; onFilter: (key: Key) => void; query: string; onQuery: (value: string) => void; placeholder: string }) {
  return (
    <div className="flex flex-col gap-2 border-b border-slate-200 p-2 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex gap-1 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Filtrer">
        {filters.map((filter) => <button key={filter.key} type="button" aria-pressed={active === filter.key} onClick={() => onFilter(filter.key)} className={`h-9 shrink-0 rounded-lg px-3 text-sm font-medium sm:h-8 ${active === filter.key ? 'bg-primary-soft text-primary-ink' : 'text-slate-500 hover:bg-slate-100'}`}>{filter.label}{filter.count === undefined ? '' : <span className="ml-1.5 text-xs opacity-70">{filter.count}</span>}</button>)}
      </div>
      <input type="search" value={query} onChange={(event) => onQuery(event.target.value)} placeholder={placeholder} aria-label="Rechercher" className={`${inputClass} lg:w-64`} />
    </div>
  )
}

// Une ligne de document cliquable, lisible sur téléphone comme sur ordinateur.
export function DocumentRow({ onClick, title, subtitle, middle, alert = false, badge, amount, note }: { onClick: () => void; title: string; subtitle: string; middle?: string; alert?: boolean; badge: React.ReactNode; amount: string; note?: string }) {
  return (
    <button type="button" onClick={onClick} className="list-row grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5 text-left sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_8rem_9rem] sm:px-4">
      <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-950">{title}</span><span className="block truncate text-xs text-slate-500">{subtitle}</span>{middle ? <span className={`block truncate text-xs sm:hidden ${alert ? 'font-medium text-rose-600' : 'text-slate-500'}`}>{middle}</span> : null}</span>
      <span className={`hidden truncate text-xs sm:block ${alert ? 'font-medium text-rose-600' : 'text-slate-500'}`}>{middle}</span>
      <span className="hidden sm:block">{badge}</span>
      <span className="text-right"><span className="block text-sm font-semibold tabular-nums text-slate-950">{amount}</span>{note ? <span className="block text-xs text-amber-700">{note}</span> : null}<span className="mt-0.5 block sm:hidden">{badge}</span></span>
    </button>
  )
}

export { Badge }
