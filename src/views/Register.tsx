'use client'

import { ArrowLeft, CreditCard, ImageIcon, LockKeyhole, Minus, Plus, Printer, Search, ShoppingCart, Smartphone, Trash2, UserPlus, Wallet, type LucideIcon } from 'lucide-react'
import { useRouter } from 'next/navigation'
import * as React from 'react'
import { TicketPaper, type TicketData } from '~/components/Ticket'
import { EmptyState, Field, FormActions, Modal, MoneyInput, buttonClass, inputClass, useAction, useFeedback } from '~/components/ui'
import { useCan, useMoney } from '~/context/CompanyContext'
import { createCustomer } from '~/server/actions/crm'
import { closePosSession, createPosSale, openPosSession } from '~/server/actions/pos'
import type { getPosData } from '~/server/queries/pos'
import { unwrap } from '~/utils/action'
import { printArea } from '~/utils/print'

type Data = Awaited<ReturnType<typeof getPosData>>
type Item = Data['items'][number]
type Method = 'cash' | 'mobile' | 'card'
type Cart = Record<string, number>

const storageKey = 'caisse-panier'
const methods: Array<{ key: Method; label: string; icon: LucideIcon }> = [
  { key: 'cash', label: 'Espèces', icon: Wallet }, { key: 'mobile', label: 'Mobile', icon: Smartphone }, { key: 'card', label: 'Carte', icon: CreditCard },
]
const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')

export function RegisterView({ data }: { data: Data }) {
  const router = useRouter()
  const can = useCan()
  const { formatMoney } = useMoney()
  const { notify, confirm } = useFeedback()
  const { run, pending } = useAction()
  const [cart, setCart] = React.useState<Cart>({})
  const [query, setQuery] = React.useState('')
  const [category, setCategory] = React.useState('')
  const [customer, setCustomer] = React.useState<{ id: string; name: string } | null>(null)
  const [method, setMethod] = React.useState<Method>('cash')
  const [discount, setDiscount] = React.useState('')
  const [received, setReceived] = React.useState('')
  const [ticket, setTicket] = React.useState<TicketData | null>(null)
  const [dialog, setDialog] = React.useState<'open' | 'close' | 'customer' | null>(null)
  const [cartOpen, setCartOpen] = React.useState(false)
  const session = data.currentSession

  // Le panier survit à un rechargement ou à une coupure de réseau.
  const restored = React.useRef(false)
  React.useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Cart
      const items = new Map(data.items.map((item) => [item.id, item]))
      setCart(Object.fromEntries(Object.entries(saved).flatMap(([itemId, quantity]) => {
        const item = items.get(itemId)
        const allowed = item ? Math.min(Number(quantity) || 0, item.stock ?? Infinity) : 0
        return allowed > 0 ? [[itemId, allowed]] : []
      })))
    } catch { /* panier illisible : on repart de zéro */ }
    restored.current = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  React.useEffect(() => {
    if (!restored.current) return
    try { localStorage.setItem(storageKey, JSON.stringify(cart)) } catch { /* stockage indisponible */ }
  }, [cart])

  const lines = Object.entries(cart).flatMap(([itemId, quantity]) => {
    const item = data.items.find((candidate) => candidate.id === itemId)
    return item && quantity > 0 ? [{ item, quantity }] : []
  })
  const count = lines.reduce((sum, line) => sum + line.quantity, 0)
  const subtotal = lines.reduce((sum, line) => sum + line.item.price * line.quantity, 0)
  const discountValue = Number(discount) || 0
  const total = Math.max(0, subtotal - discountValue)
  const receivedValue = received === '' ? null : Number(received)
  const missing = method === 'cash' && receivedValue !== null && receivedValue < total
  const blocked = !session ? 'Ouvre la caisse pour encaisser' : discountValue > subtotal ? 'La remise dépasse le total' : missing ? 'Montant reçu insuffisant' : null

  const needle = normalize(query.trim())
  const visible = data.items.filter((item) => (!category || item.categoryId === category) && (!needle || normalize(`${item.name} ${item.sku}`).includes(needle)))
  const categories = data.categories.filter((entry) => data.items.some((item) => item.categoryId === entry.id))

  function setQuantity(item: Item, quantity: number) {
    if (item.stock !== null && quantity > item.stock) {
      notify(item.stock <= 0 ? `${item.name} est en rupture de stock.` : `Il reste ${item.stock} ${item.name} en stock.`, 'error')
      return
    }
    setCart(({ [item.id]: _removed, ...rest }) => quantity > 0 ? { ...cart, [item.id]: quantity } : rest)
  }

  async function checkout() {
    if (!lines.length || blocked) return
    const sale = await run(() => unwrap(createPosSale({
      customerId: customer?.id, paymentMethod: method, discount: discountValue,
      cashReceived: method === 'cash' && receivedValue !== null ? receivedValue : undefined,
      lines: lines.map((line) => ({ itemId: line.item.id, quantity: line.quantity })),
    })))
    // Après un échec (stock vendu ailleurs, caisse clôturée) les données affichées sont périmées.
    router.refresh()
    if (!sale) return
    setTicket({ ...sale, date: sale.createdAt })
    setCart({}); setDiscount(''); setReceived(''); setCustomer(null); setQuery(''); setCartOpen(false)
  }

  return (
    <main className="lg:-mb-8 lg:grid lg:h-dvh lg:grid-cols-[minmax(0,1fr)_24rem]">
      <section className="flex min-h-0 flex-col px-4 pt-5 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-slate-950">Caisse</h1>
            <p className="text-sm text-slate-500">{session ? `Ouverte depuis ${new Date(session.openedAt).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}, ${session.tickets} ticket${session.tickets > 1 ? 's' : ''}` : 'Fermée'}</p>
          </div>
          {data.canSell ? session
            ? <button type="button" onClick={() => setDialog('close')} className={buttonClass.secondary}><LockKeyhole className="size-4" />Clôturer</button>
            : <button type="button" onClick={() => setDialog('open')} className={buttonClass.primary}><Wallet className="size-4" />Ouvrir la caisse</button> : null}
        </div>

        <label className="relative mb-3 block">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !query.trim()) return
              event.preventDefault()
              const match = data.items.find((item) => item.sku.toLowerCase() === query.trim().toLowerCase()) ?? (visible.length === 1 ? visible[0] : undefined)
              if (!match) return
              setQuantity(match, (cart[match.id] ?? 0) + 1)
              setQuery('')
            }}
            placeholder="Scanner ou rechercher un article"
            aria-label="Scanner ou rechercher un article"
            className="h-12 w-full rounded-lg border border-slate-300 bg-surface pl-11 pr-4 text-base outline-none focus:border-primary"
          />
        </label>
        {categories.length > 1 ? (
          <div className="mb-3 flex shrink-0 gap-2 overflow-x-auto pb-1">
            {[{ id: '', name: 'Tout' }, ...categories].map((entry) => (
              <button key={entry.id} type="button" aria-pressed={category === entry.id} onClick={() => setCategory(entry.id)} className={`h-9 shrink-0 rounded-full border px-4 text-sm font-medium ${category === entry.id ? 'border-primary bg-primary-soft text-primary-ink' : 'border-slate-200 bg-surface text-slate-600 hover:border-slate-300'}`}>{entry.name}</button>
            ))}
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto pb-20 lg:pb-6">
          {visible.length ? (
            <div className="grid grid-cols-2 gap-3 p-0.5 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
              {visible.map((item) => <ItemButton key={item.id} item={item} quantity={cart[item.id] ?? 0} onAdd={() => setQuantity(item, (cart[item.id] ?? 0) + 1)} />)}
            </div>
          ) : (
            <EmptyState icon={Search} title={data.items.length ? 'Aucun article trouvé' : 'Aucun article à vendre'} text={data.items.length ? 'Essaie un autre nom ou une autre catégorie.' : 'Active des produits ou des services dans le catalogue.'} />
          )}
        </div>
      </section>

      {lines.length && !cartOpen ? (
        <button type="button" onClick={() => setCartOpen(true)} className="fixed inset-x-3 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 flex h-14 items-center justify-between rounded-xl bg-primary px-5 font-semibold text-white shadow-lg lg:hidden">
          <span className="flex items-center gap-2"><ShoppingCart className="size-5" />Panier ({count})</span><span>{formatMoney(total)}</span>
        </button>
      ) : null}

      <aside aria-label="Panier" className={`${cartOpen ? 'fixed inset-0 z-40 flex' : 'hidden'} flex-col border-slate-200 bg-surface lg:static lg:flex lg:min-h-0 lg:border-l`}>
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-slate-200 px-4">
          <button type="button" onClick={() => setCartOpen(false)} className="grid size-10 place-items-center lg:hidden" aria-label="Revenir aux articles"><ArrowLeft className="size-5" /></button>
          <h2 className="flex-1 font-semibold text-slate-950">Panier{count ? ` (${count})` : ''}</h2>
          {lines.length ? <button type="button" onClick={async () => { if (await confirm({ title: 'Vider le panier ?', message: 'Tous les articles seront retirés.', confirmLabel: 'Vider', danger: true })) setCart({}) }} className="text-sm font-medium text-slate-500 hover:text-slate-950">Vider</button> : null}
        </div>
        <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
          {lines.length ? lines.map(({ item, quantity }) => (
            <div key={item.id} className="px-4 py-3">
              <div className="flex justify-between gap-3 text-sm"><span className="font-medium text-slate-950">{item.name}</span><span className="shrink-0 font-semibold tabular-nums text-slate-950">{formatMoney(item.price * quantity)}</span></div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-xs text-slate-500">{formatMoney(item.price)} l’unité</span>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => setQuantity(item, quantity - 1)} className={buttonClass.icon} aria-label={`Retirer un ${item.name}`}>{quantity === 1 ? <Trash2 className="size-3.5" /> : <Minus className="size-3.5" />}</button>
                  <input inputMode="numeric" aria-label={`Quantité de ${item.name}`} value={quantity} onChange={(event) => { const next = Number(event.target.value.replace(/\D/g, '')); if (next > 0) setQuantity(item, next) }} className="h-8 w-12 rounded-lg border border-slate-200 bg-surface text-center text-sm font-semibold" />
                  <button type="button" onClick={() => setQuantity(item, quantity + 1)} className={buttonClass.icon} aria-label={`Ajouter un ${item.name}`}><Plus className="size-3.5" /></button>
                </div>
              </div>
            </div>
          )) : <EmptyState icon={ShoppingCart} title="Panier vide" text="Touche un article pour l’ajouter." />}
        </div>
        <div className="shrink-0 space-y-3 border-t border-slate-200 p-4">
          <div className="flex gap-2">
            <select aria-label="Client" value={customer?.id ?? ''} onChange={(event) => setCustomer(data.customers.find((entry) => entry.id === event.target.value) ?? null)} className={inputClass}>
              <option value="">Client comptoir</option>
              {customer && !data.customers.some((entry) => entry.id === customer.id) ? <option value={customer.id}>{customer.name}</option> : null}
              {data.customers.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
            {can('customer.create') ? <button type="button" onClick={() => setDialog('customer')} className={`${buttonClass.secondary} shrink-0 px-3`} aria-label="Nouveau client"><UserPlus className="size-4" /></button> : null}
          </div>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Mode de paiement">
            {methods.map((entry) => <button key={entry.key} type="button" aria-pressed={method === entry.key} onClick={() => setMethod(entry.key)} className={`flex h-11 items-center justify-center gap-1.5 rounded-lg border text-sm font-medium ${method === entry.key ? 'border-primary bg-primary-soft text-primary-ink' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}><entry.icon className="size-4" />{entry.label}</button>)}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Remise"><MoneyInput value={discount} onChange={setDiscount} placeholder="0" /></Field>
            {method === 'cash' ? <Field label="Montant reçu"><MoneyInput value={received} onChange={setReceived} placeholder="Facultatif" /></Field> : null}
          </div>
          <div className="space-y-1 tabular-nums">
            {discountValue ? <p className="flex justify-between text-sm text-slate-500"><span>Sous-total</span><span>{formatMoney(subtotal)}</span></p> : null}
            <p className="flex justify-between text-2xl font-semibold text-slate-950"><span>Total</span><span>{formatMoney(total)}</span></p>
            {method === 'cash' && receivedValue !== null && !missing && lines.length ? <p className="flex justify-between text-base font-semibold text-emerald-700"><span>À rendre</span><span>{formatMoney(receivedValue - total)}</span></p> : null}
          </div>
          <button type="button" onClick={() => void checkout()} disabled={!lines.length || pending || Boolean(blocked) || !data.canSell} className="h-14 w-full rounded-lg bg-primary text-base font-semibold text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50">
            {pending ? 'Encaissement…' : lines.length && blocked ? blocked : 'Encaisser'}
          </button>
        </div>
      </aside>

      {dialog === 'open' ? <OpenDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'close' && session ? <CloseDialog session={session} onClose={() => setDialog(null)} /> : null}
      {dialog === 'customer' ? <CustomerDialog onClose={() => setDialog(null)} onCreated={setCustomer} /> : null}
      {ticket ? (
        <Modal title="Vente encaissée" size="sm" onClose={() => setTicket(null)}>
          {ticket.cashReceived !== null && ticket.cashReceived > ticket.total ? <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-center text-lg font-semibold text-emerald-700">À rendre : {formatMoney(ticket.cashReceived - ticket.total)}</p> : null}
          <TicketPaper ticket={ticket} />
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => printArea('.ticket-print-area')} className={buttonClass.secondary}><Printer className="size-4" />Imprimer</button>
            <button type="button" autoFocus onClick={() => setTicket(null)} className={buttonClass.primary}>Nouvelle vente</button>
          </div>
        </Modal>
      ) : null}
    </main>
  )
}

function ItemButton({ item, quantity, onAdd }: { item: Item; quantity: number; onAdd: () => void }) {
  const { formatMoney } = useMoney()
  const out = item.stock !== null && item.stock <= 0
  const low = item.stock !== null && item.stock <= (item.minStockLevel ?? 0)
  return (
    <button type="button" onClick={onAdd} disabled={out} className={`relative overflow-hidden rounded-xl border bg-surface text-left disabled:opacity-50 ${quantity ? 'border-primary' : 'border-slate-200 hover:border-slate-400'}`}>
      <span className="flex aspect-[4/3] items-center justify-center bg-slate-100 text-slate-300">{item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-7" />}</span>
      {quantity ? <span className="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-primary text-sm font-semibold text-white">{quantity}</span> : null}
      <span className="block p-3">
        <span className="line-clamp-2 min-h-10 text-sm font-medium text-slate-950">{item.name}</span>
        <span className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2"><span className="font-semibold tabular-nums text-slate-950">{formatMoney(item.price)}</span><span className={`text-xs ${low ? 'text-rose-700' : 'text-slate-500'}`}>{item.stock === null ? 'Service' : out ? 'Rupture' : `${item.stock} en stock`}</span></span>
      </span>
    </button>
  )
}

function OpenDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter()
  const { run, pending } = useAction()
  return (
    <Modal title="Ouvrir la caisse" size="sm" onClose={onClose}>
      <form onSubmit={async (event) => {
        event.preventDefault()
        const openingBalance = Number(new FormData(event.currentTarget).get('opening')) || 0
        if (!(await run(() => unwrap(openPosSession({ openingBalance })), 'Caisse ouverte.'))) return
        onClose(); router.refresh()
      }}>
        <Field label="Espèces déjà dans le tiroir" hint="Le fond de caisse, pour calculer l’écart à la clôture."><MoneyInput name="opening" autoFocus defaultValue={0} /></Field>
        <FormActions onCancel={onClose} pending={pending} submitLabel="Ouvrir" />
      </form>
    </Modal>
  )
}

function CloseDialog({ session, onClose }: { session: NonNullable<Data['currentSession']>; onClose: () => void }) {
  const router = useRouter()
  const { formatMoney, formatSignedMoney } = useMoney()
  const { run, pending } = useAction()
  const [counted, setCounted] = React.useState('')
  const difference = counted === '' ? null : Number(counted) - session.expected
  const rows: Array<[string, string]> = [['Fond de caisse', formatMoney(session.openingBalance)], ['Ventes en espèces', formatMoney(session.cashSales)], ...(session.cashRefunds ? [['Remboursements en espèces', `−${formatMoney(session.cashRefunds)}`] as [string, string]] : [])]
  return (
    <Modal title="Clôturer la caisse" size="sm" onClose={onClose}>
      <form onSubmit={async (event) => {
        event.preventDefault()
        if (counted === '') return
        if (!(await run(() => unwrap(closePosSession({ closingBalance: Number(counted) })), 'Caisse clôturée.'))) return
        onClose(); router.refresh()
      }}>
        <dl className="mb-4 space-y-2 text-sm">
          {rows.map(([label, value]) => <div key={label} className="flex justify-between"><dt className="text-slate-500">{label}</dt><dd className="tabular-nums">{value}</dd></div>)}
          <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold"><dt>Attendu dans le tiroir</dt><dd className="tabular-nums">{formatMoney(session.expected)}</dd></div>
        </dl>
        <Field label="Montant compté"><MoneyInput value={counted} onChange={setCounted} required autoFocus /></Field>
        {difference !== null ? <p className={`mt-3 rounded-lg px-3 py-2 text-sm font-medium ${difference === 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{difference === 0 ? 'Le compte est juste.' : `Écart : ${formatSignedMoney(Math.abs(difference), difference > 0 ? '+' : '-')}`}</p> : null}
        <FormActions onCancel={onClose} pending={pending} submitLabel="Clôturer" />
      </form>
    </Modal>
  )
}

function CustomerDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (customer: { id: string; name: string }) => void }) {
  const router = useRouter()
  const { run, pending } = useAction()
  return (
    <Modal title="Nouveau client" size="sm" onClose={onClose}>
      <form className="grid gap-4" onSubmit={async (event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const customer = await run(() => unwrap(createCustomer({ name: String(form.get('name')), phone: String(form.get('phone')) })), 'Client ajouté.')
        if (!customer) return
        onCreated(customer); onClose(); router.refresh()
      }}>
        <Field label="Nom"><input name="name" required autoFocus className={inputClass} /></Field>
        <Field label="Téléphone"><input name="phone" type="tel" className={inputClass} /></Field>
        <FormActions onCancel={onClose} pending={pending} submitLabel="Ajouter" />
      </form>
    </Modal>
  )
}
