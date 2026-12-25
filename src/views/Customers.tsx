'use client'

import { Mail, MapPin, Pencil, Phone, Plus, Search, Trash2, Users, Wallet } from 'lucide-react'
import * as React from 'react'
import { Can, useMoney } from '~/context/CompanyContext'
import { Badge, EmptyState, Field, FormActions, Modal, PageHeader, StatCard, buttonClass, inputClass, useAction, useFeedback } from '~/components/ui'
import { downloadCsv } from '~/utils/csvExport'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createCustomer, deleteCustomer, updateCustomer } from '~/server/actions/crm'
import { unwrap } from '~/utils/action'
import { useUrlIntent } from '~/utils/hooks'
import type { getCustomersData } from '~/server/queries/crm'

type Data = Awaited<ReturnType<typeof getCustomersData>>

type Customer = Awaited<ReturnType<typeof getCustomersData>>['customers'][number]

export function CustomersView({ data }: { data: Data }) {
  const { customers } = data
  const router = useRouter()
  const { formatMoney } = useMoney()
  const { confirm } = useFeedback()
  const { run, pending } = useAction()
  const [query, setQuery] = React.useState('')
  const [editing, setEditing] = React.useState<Customer | 'new' | null>(null)
  useUrlIntent({ onNew: () => setEditing('new'), onQuery: setQuery, onId: (id) => setQuery(data.customers.find((customer) => customer.id === id)?.name ?? '') })

  const visible = React.useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return customers
    return customers.filter((customer) =>
      [customer.name, customer.email, customer.phone, customer.city].some((value) => value?.toLowerCase().includes(needle)),
    )
  }, [customers, query])

  const totalDue = customers.reduce((sum, customer) => sum + customer.balanceDue, 0)
  const withDebt = customers.filter((customer) => customer.balanceDue > 0).length

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const payload = {
      name: String(form.get('name') ?? ''),
      email: String(form.get('email') ?? ''),
      phone: String(form.get('phone') ?? ''),
      address: String(form.get('address') ?? ''),
      city: String(form.get('city') ?? ''),
      taxId: String(form.get('taxId') ?? ''),
      notes: String(form.get('notes') ?? ''),
    }
    const current = editing
    const result = await run(
      () => current && current !== 'new'
        ? unwrap(updateCustomer({ ...payload, customerId: current.id }))
        : unwrap(createCustomer(payload)),
      current && current !== 'new' ? 'Client modifié.' : 'Client ajouté.',
    )
    if (!result) return
    setEditing(null)
    await router.refresh()
  }

  async function remove(customer: Customer) {
    const ok = await confirm({
      title: 'Supprimer ce client ?',
      message: `« ${customer.name} » sera supprimé définitivement.`,
      confirmLabel: 'Supprimer',
      danger: true,
    })
    if (!ok) return
    const result = await run(() => unwrap(deleteCustomer({ customerId: customer.id })), 'Client supprimé.')
    if (result) await router.refresh()
  }

  function exportCsv() {
    downloadCsv('clients.csv', visible, [
      { header: 'Nom', value: (c) => c.name },
      { header: 'Email', value: (c) => c.email },
      { header: 'Téléphone', value: (c) => c.phone },
      { header: 'Ville', value: (c) => c.city },
      { header: 'Adresse', value: (c) => c.address },
      { header: 'NCC / RCCM', value: (c) => c.taxId },
      { header: "Chiffre d'affaires", value: (c) => c.revenue },
      { header: 'Solde dû', value: (c) => c.balanceDue },
    ])
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader
        title="Clients"
        description="Touche un nom pour voir ses factures et ce qu’il doit."
        actions={(
          <>
            <button type="button" onClick={exportCsv} disabled={!visible.length} className={buttonClass.secondary}>Exporter</button>
            <Can do="customer.create"><button type="button" onClick={() => setEditing('new')} className={buttonClass.primary}>
              <Plus className="size-4" />Nouveau client
            </button></Can>
          </>
        )}
      />

      <section className="stat-grid">
        <StatCard title="Clients" value={customers.length.toString()} icon={Users} />
        <StatCard title="Reste à encaisser" value={formatMoney(totalDue)} icon={Wallet} tone={totalDue > 0 ? 'alert' : 'default'} />
        <StatCard title="Clients avec impayés" value={withDebt.toString()} detail="Factures émises non soldées" />
      </section>

      <section className="panel overflow-hidden rounded-xl">
        <div className="border-b border-slate-200 p-3">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Rechercher par nom, email, téléphone ou ville"
              className={`${inputClass} pl-9`}
            />
          </label>
        </div>

        {visible.length ? (
          <div className="divide-y divide-slate-100">
            {visible.map((customer) => (
              <article key={customer.id} className="list-row grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-3 py-2.5 sm:px-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_auto_auto]">
                <div className="min-w-0">
                  <Link href={`/crm/customers/${customer.id}`} className="block truncate text-sm font-semibold text-slate-950 hover:text-primary-ink hover:underline">{customer.name}</Link>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {customer.invoiceCount} facture{customer.invoiceCount > 1 ? 's' : ''} · {customer.ticketCount} ticket{customer.ticketCount > 1 ? 's' : ''}
                    {customer.taxId ? ` · NCC ${customer.taxId}` : ''}
                  </p>
                </div>
                <div className="order-3 min-w-0 space-y-0.5 text-xs md:order-none text-slate-500">
                  {customer.phone ? <p className="flex items-center gap-1.5"><Phone className="size-3" />{customer.phone}</p> : null}
                  {customer.email ? <p className="flex items-center gap-1.5 truncate"><Mail className="size-3" />{customer.email}</p> : null}
                  {customer.city || customer.address ? <p className="flex items-center gap-1.5 truncate"><MapPin className="size-3" />{[customer.address, customer.city].filter(Boolean).join(', ')}</p> : null}
                  {!customer.phone && !customer.email && !customer.city && !customer.address ? <p>Aucune coordonnée</p> : null}
                </div>
                <div className="order-2 text-right md:order-none">
                  <p className="text-sm font-semibold text-slate-950">{formatMoney(customer.revenue)}</p>
                  {customer.balanceDue > 0
                    ? <Badge tone="amber">Doit {formatMoney(customer.balanceDue)}</Badge>
                    : <p className="text-xs font-semibold text-slate-400">À jour</p>}
                </div>
                <div className="order-4 flex justify-end gap-2 md:order-none">
                  <Can do="customer.update"><button type="button" onClick={() => setEditing(customer)} className={buttonClass.icon} aria-label={`Modifier ${customer.name}`}>
                    <Pencil className="size-3.5" />
                  </button></Can>
                  <Can do="customer.delete"><button type="button" onClick={() => void remove(customer)} disabled={pending} className={buttonClass.iconDanger} aria-label={`Supprimer ${customer.name}`}>
                    <Trash2 className="size-3.5" />
                  </button></Can>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Users}
            title={customers.length ? 'Aucun client ne correspond' : 'Aucun client pour le moment'}
            text={customers.length ? 'Essaie un autre mot-clé.' : 'Ajoute tes clients pour les retrouver en caisse, sur les devis et les factures.'}
            action={customers.length ? null : <Can do="customer.create"><button type="button" onClick={() => setEditing('new')} className={buttonClass.primary}><Plus className="size-4" />Ajouter un client</button></Can>}
          />
        )}
      </section>

      {editing ? (
        <Modal title={editing === 'new' ? 'Nouveau client' : `Modifier ${editing.name}`} onClose={() => setEditing(null)}>
          <CustomerForm customer={editing === 'new' ? null : editing} onSubmit={save} onCancel={() => setEditing(null)} pending={pending} />
        </Modal>
      ) : null}
    </main>
  )
}

function CustomerForm({ customer, onSubmit, onCancel, pending }: {
  customer: Customer | null
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void
  onCancel: () => void
  pending: boolean
}) {
  return (
    <form onSubmit={onSubmit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nom ou raison sociale" className="sm:col-span-2">
          <input name="name" required autoFocus defaultValue={customer?.name ?? ''} className={inputClass} />
        </Field>
        <Field label="Téléphone">
          <input name="phone" type="tel" defaultValue={customer?.phone ?? ''} className={inputClass} />
        </Field>
        <Field label="Email">
          <input name="email" type="email" defaultValue={customer?.email ?? ''} className={inputClass} />
        </Field>
        <Field label="Adresse">
          <input name="address" defaultValue={customer?.address ?? ''} className={inputClass} />
        </Field>
        <Field label="Ville">
          <input name="city" defaultValue={customer?.city ?? ''} className={inputClass} />
        </Field>
        <Field label="NCC / RCCM" hint="Affiché sur les factures pour les clients professionnels.">
          <input name="taxId" defaultValue={customer?.taxId ?? ''} className={inputClass} />
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <textarea name="notes" rows={3} defaultValue={customer?.notes ?? ''} className={inputClass} />
        </Field>
      </div>
      <FormActions onCancel={onCancel} pending={pending} submitLabel={customer ? 'Enregistrer' : 'Ajouter le client'} />
    </form>
  )
}
