'use client'

import { Download, Mail, Pencil, Phone, Plus, Search, Trash2, Truck } from 'lucide-react'
import { useRouter } from 'next/navigation'
import * as React from 'react'
import { Badge, EmptyState, Field, FormActions, Modal, PageHeader, StatCard, buttonClass, formatDate, inputClass, useAction, useFeedback } from '~/components/ui'
import { useCan, useMoney } from '~/context/CompanyContext'
import { createVendor, deleteVendor, updateVendor } from '~/server/actions/purchases'
import type { getVendorData } from '~/server/queries/purchases'
import { unwrap } from '~/utils/action'
import { downloadCsv } from '~/utils/csvExport'
import { useUrlIntent } from '~/utils/hooks'

type Data = Awaited<ReturnType<typeof getVendorData>>
type Vendor = Data['vendors'][number]

const statuses = { Strategique: ['Stratégique', 'green'], Actif: ['Actif', 'blue'], 'A surveiller': ['À surveiller', 'amber'], Suspendu: ['Suspendu', 'red'] } as const
type Status = keyof typeof statuses

export function VendorsView({ data }: { data: Data }) {
  const router = useRouter()
  const canManage = useCan()('finance.manage')
  const { formatMoney } = useMoney()
  const { confirm } = useFeedback()
  const { run, pending } = useAction()
  const [query, setQuery] = React.useState('')
  const [editing, setEditing] = React.useState<Vendor | 'new' | null>(null)
  useUrlIntent({ onNew: () => setEditing('new'), onId: (id) => setQuery(data.vendors.find((vendor) => vendor.id === id)?.name ?? ''), onQuery: setQuery })
  const needle = query.trim().toLowerCase()
  const visible = data.vendors.filter((vendor) => !needle || `${vendor.name} ${vendor.category} ${vendor.city} ${vendor.owner}`.toLowerCase().includes(needle))
  const vendor = editing === 'new' ? null : editing

  async function remove(target: Vendor) {
    if (!await confirm({ title: 'Supprimer ce fournisseur ?', message: `La fiche de ${target.name} sera supprimée définitivement. Un fournisseur qui a déjà des factures ne peut pas l’être.`, confirmLabel: 'Supprimer', danger: true })) return
    if (await run(() => unwrap(deleteVendor({ id: target.id })), 'Fournisseur supprimé.')) router.refresh()
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '').trim()
    const payload = { name: text('name'), category: text('category'), owner: text('owner'), city: text('city'), email: text('email'), phone: text('phone'), contract: text('contract'), paymentTerms: text('paymentTerms') }
    const result = await run(() => vendor ? unwrap(updateVendor({ ...payload, id: vendor.id, status: text('status') as Status })) : unwrap(createVendor(payload)), vendor ? 'Fournisseur modifié.' : 'Fournisseur ajouté.')
    if (!result) return
    setEditing(null); router.refresh()
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader title="Fournisseurs" description="Contacts, achats et sommes à payer." actions={<>
        <button type="button" disabled={!visible.length} className={buttonClass.secondary} onClick={() => downloadCsv('fournisseurs.csv', visible, [
          { header: 'Nom', value: (row) => row.name }, { header: 'Catégorie', value: (row) => row.category }, { header: 'Contact', value: (row) => row.owner }, { header: 'Ville', value: (row) => row.city },
          { header: 'Téléphone', value: (row) => row.phone }, { header: 'E-mail', value: (row) => row.email }, { header: 'Achats', value: (row) => row.purchased }, { header: 'À payer', value: (row) => row.due },
        ])}><Download className="size-4" />Exporter</button>
        {canManage ? <button type="button" onClick={() => setEditing('new')} className={buttonClass.primary}><Plus className="size-4" />Nouveau fournisseur</button> : null}
      </>} />
      <div className="stat-grid">
        <StatCard title="Fournisseurs" value={String(data.vendors.length)} />
        <StatCard title="Achats cumulés" value={formatMoney(data.vendors.reduce((sum, row) => sum + row.purchased, 0))} />
        <StatCard title="À payer" value={formatMoney(data.vendors.reduce((sum, row) => sum + row.due, 0))} />
      </div>
      <section className="panel overflow-hidden rounded-xl">
        <label className="relative block border-b border-slate-200 p-3"><Search className="pointer-events-none absolute left-6 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nom, catégorie, ville" aria-label="Rechercher un fournisseur" className={`${inputClass} pl-9`} /></label>
        {visible.length ? <ul className="divide-y divide-slate-100">{visible.map((row) => {
          const [label, tone] = statuses[row.status as Status] ?? [row.status, 'slate']
          return (
            <li key={row.id} className="list-row grid gap-3 px-4 py-2.5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-center">
              <div className="min-w-0"><p className="flex items-center gap-2 font-semibold text-slate-950"><span className="truncate">{row.name}</span><Badge tone={tone}>{label}</Badge></p><p className="truncate text-xs text-slate-500">{[row.category, row.city, row.paymentTerms].filter(Boolean).join(' · ')}</p></div>
              <div className="space-y-0.5 text-sm text-slate-600">
                {row.phone ? <a href={`tel:${row.phone}`} className="flex items-center gap-1.5 hover:underline"><Phone className="size-3.5" />{row.phone}</a> : null}
                {row.email ? <a href={`mailto:${row.email}`} className="flex items-center gap-1.5 truncate hover:underline"><Mail className="size-3.5" />{row.email}</a> : null}
              </div>
              <div className="text-sm md:text-right"><p className="font-semibold tabular-nums text-slate-950">{formatMoney(row.purchased)}</p><p className="text-xs text-slate-500">{row.invoiceCount ? `${row.invoiceCount} facture${row.invoiceCount > 1 ? 's' : ''}, dernière le ${formatDate(row.lastPurchase)}` : 'Aucun achat'}</p>{row.due ? <p className="text-xs font-medium text-amber-700">{formatMoney(row.due)} à payer</p> : null}</div>
              {canManage ? <div className="flex gap-2"><button type="button" onClick={() => setEditing(row)} className={buttonClass.icon} aria-label={`Modifier ${row.name}`}><Pencil className="size-3.5" /></button><button type="button" disabled={pending} onClick={() => void remove(row)} className={buttonClass.iconDanger} aria-label={`Supprimer ${row.name}`}><Trash2 className="size-3.5" /></button></div> : null}
            </li>
          )
        })}</ul> : <EmptyState icon={Truck} title={data.vendors.length ? 'Aucun fournisseur trouvé' : 'Aucun fournisseur'} text={data.vendors.length ? 'Change la recherche.' : 'Ajoute tes fournisseurs pour suivre tes achats.'} />}
      </section>
      {editing ? (
        <Modal title={vendor ? `Modifier ${vendor.name}` : 'Nouveau fournisseur'} onClose={() => setEditing(null)}>
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            <Field label="Nom"><input name="name" required autoFocus defaultValue={vendor?.name} className={inputClass} /></Field>
            <Field label="Catégorie"><input name="category" required defaultValue={vendor?.category} placeholder="Ex. : Électronique" className={inputClass} /></Field>
            <Field label="Contact"><input name="owner" defaultValue={vendor?.owner} className={inputClass} /></Field>
            <Field label="Ville"><input name="city" defaultValue={vendor?.city} className={inputClass} /></Field>
            <Field label="Téléphone"><input name="phone" type="tel" defaultValue={vendor?.phone} className={inputClass} /></Field>
            <Field label="E-mail"><input name="email" type="email" defaultValue={vendor?.email} className={inputClass} /></Field>
            <Field label="Délai de paiement"><input name="paymentTerms" list="delais" defaultValue={vendor?.paymentTerms ?? '30 jours'} className={inputClass} /><datalist id="delais">{['Comptant', '15 jours', '30 jours', '45 jours', '60 jours'].map((value) => <option key={value} value={value} />)}</datalist></Field>
            <Field label="Contrat"><input name="contract" defaultValue={vendor?.contract} className={inputClass} /></Field>
            {vendor ? <Field label="Statut"><select name="status" defaultValue={vendor.status} className={inputClass}>{Object.entries(statuses).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}</select></Field> : null}
            <div className="sm:col-span-2"><FormActions onCancel={() => setEditing(null)} pending={pending} /></div>
          </form>
        </Modal>
      ) : null}
    </main>
  )
}
