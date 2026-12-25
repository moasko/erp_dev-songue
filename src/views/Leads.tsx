'use client'

import { Mail, Pencil, Phone, Plus, Search, Target, Trash2, UserCheck } from 'lucide-react'
import { useRouter } from 'next/navigation'
import * as React from 'react'
import { Badge, EmptyState, Field, FormActions, Modal, PageHeader, buttonClass, inputClass, useAction, useFeedback } from '~/components/ui'
import { useCan } from '~/context/CompanyContext'
import { convertCrmLead, createCrmLead, deleteCrmLead, updateCrmLead } from '~/server/actions/crm'
import type { getCrmData } from '~/server/queries/crm'
import { unwrap } from '~/utils/action'
import { useUrlIntent } from '~/utils/hooks'

type Lead = Awaited<ReturnType<typeof getCrmData>>['leads'][number]
const statuses = { New: ['Nouveau', 'blue'], Contacted: ['Contacté', 'amber'], Qualified: ['Qualifié', 'green'], Lost: ['Perdu', 'slate'], Converted: ['Devenu client', 'green'] } as const
type Status = keyof typeof statuses
const sources = ['Boutique', 'Recommandation', 'Réseaux sociaux', 'Site web', 'Appel', 'Autre']

export function LeadsView({ data }: { data: { leads: Lead[] } }) {
  const router = useRouter()
  const can = useCan()
  const { confirm } = useFeedback()
  const { run, pending } = useAction()
  const [query, setQuery] = React.useState('')
  const [status, setStatus] = React.useState<Status | 'open' | 'all'>('open')
  const [editing, setEditing] = React.useState<Lead | 'new' | null>(null)
  useUrlIntent({ onNew: () => setEditing('new'), onQuery: (value) => { setQuery(value); setStatus('all') }, onId: (id) => { setStatus('all'); setQuery(data.leads.find((lead) => lead.id === id)?.name ?? '') } })
  const lead = editing === 'new' ? null : editing
  const needle = query.trim().toLowerCase()
  const visible = data.leads.filter((row) => (status === 'all' || (status === 'open' ? !['Lost', 'Converted'].includes(row.status) : row.status === status)) && (!needle || `${row.name} ${row.company ?? ''} ${row.email ?? ''} ${row.phone ?? ''}`.toLowerCase().includes(needle)))

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '').trim()
    const payload = { name: text('name'), company: text('company'), email: text('email'), phone: text('phone'), source: text('source') || 'Autre' }
    const result = await run(() => lead ? unwrap(updateCrmLead({ ...payload, leadId: lead.id, status: text('status') as Status })) : unwrap(createCrmLead(payload)), lead ? 'Prospect modifié.' : 'Prospect ajouté.')
    if (!result) return
    setEditing(null); router.refresh()
  }

  async function convert(row: Lead) {
    if (!await confirm({ title: 'Créer la fiche client ?', message: `${row.company || row.name} rejoindra le fichier clients et pourra recevoir des devis et des factures.`, confirmLabel: 'Créer le client' })) return
    if (await run(() => unwrap(convertCrmLead({ leadId: row.id })), 'Client créé.')) router.refresh()
  }

  async function remove(row: Lead) {
    if (!await confirm({ title: 'Supprimer ce prospect ?', message: `« ${row.name} » sera supprimé définitivement.`, confirmLabel: 'Supprimer', danger: true })) return
    if (await run(() => unwrap(deleteCrmLead({ leadId: row.id })), 'Prospect supprimé.')) router.refresh()
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader title="Prospects" description="Contacts à relancer avant qu’ils deviennent clients." actions={can('customer.create') ? <button type="button" onClick={() => setEditing('new')} className={buttonClass.primary}><Plus className="size-4" />Nouveau prospect</button> : null} />
      <section className="panel overflow-hidden rounded-xl">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-3 sm:flex-row">
          <label className="relative block flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nom, entreprise, téléphone" aria-label="Rechercher un prospect" className={`${inputClass} pl-9`} /></label>
          <select aria-label="Filtrer par statut" value={status} onChange={(event) => setStatus(event.target.value as Status)} className={`${inputClass} sm:w-52`}><option value="open">En cours</option><option value="all">Tous</option>{Object.entries(statuses).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}</select>
        </div>
        {visible.length ? <ul className="divide-y divide-slate-100">{visible.map((row) => {
          const [label, tone] = statuses[row.status as Status] ?? [row.status, 'slate']
          return (
            <li key={row.id} className="list-row flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-2.5">
              <div className="min-w-48 flex-1"><p className="flex items-center gap-2 font-semibold text-slate-950">{row.name}<Badge tone={tone}>{label}</Badge></p><p className="text-xs text-slate-500">{[row.company, row.source].filter(Boolean).join(' · ')}</p></div>
              <div className="flex flex-wrap gap-4 text-sm text-slate-600">{row.phone ? <a href={`tel:${row.phone}`} className="flex items-center gap-1.5 hover:underline"><Phone className="size-3.5" />{row.phone}</a> : null}{row.email ? <a href={`mailto:${row.email}`} className="flex items-center gap-1.5 hover:underline"><Mail className="size-3.5" />{row.email}</a> : null}</div>
              <div className="flex items-center gap-2">
                {row.status !== 'Converted' && can('customer.create') ? <button type="button" disabled={pending} onClick={() => void convert(row)} className={`${buttonClass.secondary} h-8 px-3`}><UserCheck className="size-4" />Créer le client</button> : null}
                {can('customer.update') ? <button type="button" onClick={() => setEditing(row)} className={buttonClass.icon} aria-label={`Modifier ${row.name}`}><Pencil className="size-3.5" /></button> : null}
                {can('customer.delete') ? <button type="button" disabled={pending} onClick={() => void remove(row)} className={buttonClass.iconDanger} aria-label={`Supprimer ${row.name}`}><Trash2 className="size-3.5" /></button> : null}
              </div>
            </li>
          )
        })}</ul> : <EmptyState icon={Target} title={data.leads.length ? 'Aucun prospect trouvé' : 'Aucun prospect'} text={data.leads.length ? 'Change la recherche ou le statut.' : 'Note ici les personnes intéressées pour ne pas oublier de les relancer.'} />}
      </section>
      {editing ? (
        <Modal title={lead ? `Modifier ${lead.name}` : 'Nouveau prospect'} onClose={() => setEditing(null)}>
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            <Field label="Nom"><input name="name" required autoFocus defaultValue={lead?.name} className={inputClass} /></Field>
            <Field label="Entreprise"><input name="company" defaultValue={lead?.company ?? ''} className={inputClass} /></Field>
            <Field label="Téléphone"><input name="phone" type="tel" defaultValue={lead?.phone ?? ''} className={inputClass} /></Field>
            <Field label="E-mail"><input name="email" type="email" defaultValue={lead?.email ?? ''} className={inputClass} /></Field>
            <Field label="Origine"><input name="source" list="origines" defaultValue={lead?.source ?? 'Boutique'} className={inputClass} /><datalist id="origines">{sources.map((source) => <option key={source} value={source} />)}</datalist></Field>
            {lead ? <Field label="Statut"><select name="status" defaultValue={lead.status} className={inputClass}>{Object.entries(statuses).filter(([key]) => key !== 'Converted' || lead.status === 'Converted').map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}</select></Field> : null}
            <div className="sm:col-span-2"><FormActions onCancel={() => setEditing(null)} pending={pending} /></div>
          </form>
        </Modal>
      ) : null}
    </main>
  )
}
