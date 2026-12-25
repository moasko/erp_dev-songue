'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import { adjustStock } from '~/server/actions/catalog'
import { unwrap } from '~/utils/action'
import { Field, FormActions, Modal, inputClass, useAction } from './ui'

export function StockAdjustModal({ item, onClose }: { item: { id: string; name: string; stock: number }; onClose: () => void }) {
  const router = useRouter()
  const { run, pending } = useAction()
  const [counted, setCounted] = React.useState('')
  const difference = counted === '' ? 0 : Number(counted) - item.stock
  return (
    <Modal title="Compter le stock" description={item.name} size="sm" onClose={onClose}>
      <form className="grid gap-4" onSubmit={async (event) => {
        event.preventDefault()
        const reason = String(new FormData(event.currentTarget).get('reason'))
        if (!(await run(() => unwrap(adjustStock({ itemId: item.id, countedStock: Number(counted), reason })), 'Stock mis à jour.'))) return
        onClose(); router.refresh()
      }}>
        <p className="text-sm text-slate-600">Stock enregistré : <b className="font-semibold text-slate-950">{item.stock}</b></p>
        <Field label="Quantité comptée" hint={difference ? `Écart : ${difference > 0 ? '+' : '−'}${Math.abs(difference)}` : undefined}><input type="number" min={0} step={1} required autoFocus value={counted} onChange={(event) => setCounted(event.target.value)} className={inputClass} /></Field>
        <Field label="Motif"><input name="reason" required list="motifs-stock" className={inputClass} /><datalist id="motifs-stock">{['Livraison reçue', 'Inventaire', 'Casse', 'Perte ou vol', 'Erreur de saisie'].map((value) => <option key={value} value={value} />)}</datalist></Field>
        <FormActions onCancel={onClose} pending={pending} />
      </form>
    </Modal>
  )
}
