'use client'

import { ClipboardCheck, Package, Plus, Tags, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import * as React from 'react'
import { CategoryManager } from '~/components/CategoryManager'
import { ImageUploadField } from '~/components/ImageUploadField'
import { StockAdjustModal } from '~/components/StockAdjustModal'
import { ListToolbar } from '~/components/documents'
import { Badge, EmptyState, Field, FormActions, Modal, MoneyInput, PageHeader, buttonClass, inputClass, useAction, useFeedback } from '~/components/ui'
import { Can, useCan, useMoney } from '~/context/CompanyContext'
import { createCatalogCategory, createCatalogItem, deleteCatalogItem, updateCatalogItem } from '~/server/actions/catalog'
import type { getCatalogData } from '~/server/queries/stock'
import { unwrap } from '~/utils/action'
import { useUrlIntent } from '~/utils/hooks'
import { isLow, isOut } from '~/utils/stock'

type Data = Awaited<ReturnType<typeof getCatalogData>>
type Item = Data['items'][number]
type ItemType = 'Product' | 'Service'
type Filter = 'all' | 'Product' | 'Service' | 'low' | 'inactive'

const filters: Array<{ key: Filter; label: string; match: (item: Item) => boolean }> = [
  { key: 'all', label: 'Tous', match: (item) => item.status !== 'Archived' },
  { key: 'Product', label: 'Produits', match: (item) => item.type === 'Product' && item.status !== 'Archived' },
  { key: 'Service', label: 'Services', match: (item) => item.type === 'Service' && item.status !== 'Archived' },
  { key: 'low', label: 'À racheter', match: (item) => item.status === 'Active' && (isOut(item) || isLow(item)) },
  { key: 'inactive', label: 'Hors vente', match: (item) => item.status !== 'Active' },
]

export function ProductsView({ data }: { data: Data }) {
  const { formatMoney } = useMoney()
  const router = useRouter()
  const canManage = useCan()('inventory.manage')
  const [query, setQuery] = React.useState('')
  const [filter, setFilter] = React.useState<Filter>('all')
  const [editing, setEditing] = React.useState<{ item: Item | null; type: ItemType } | null>(null)
  const [adjusting, setAdjusting] = React.useState<Item | null>(null)
  const [managing, setManaging] = React.useState(false)
  useUrlIntent({
    onNew: () => { if (canManage) setEditing({ item: null, type: 'Product' }) },
    onQuery: setQuery,
    onId: (id) => { const item = data.items.find((entry) => entry.id === id); if (!item) return; setQuery(item.name); if (item.status === 'Archived') setFilter('inactive') },
  })

  const needle = query.trim().toLowerCase()
  const visible = data.items.filter((item) => filters.find((entry) => entry.key === filter)!.match(item) && (!needle || [item.name, item.sku, item.category?.name, item.supplier].some((value) => value?.toLowerCase().includes(needle))))
  const open = (item: Item) => { if (canManage) setEditing({ item, type: item.type as ItemType }) }

  return (
    <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      <PageHeader title="Produits et services" description="Ce que DevSongue vend, avec son prix et sa marge." actions={<Can do="inventory.manage">
        <button type="button" onClick={() => setManaging(true)} className={buttonClass.secondary}><Tags className="size-4" />Catégories</button>
        <button type="button" onClick={() => setEditing({ item: null, type: 'Service' })} className={buttonClass.secondary}><Plus className="size-4" />Service</button>
        <button type="button" onClick={() => setEditing({ item: null, type: 'Product' })} className={buttonClass.primary}><Plus className="size-4" />Produit</button>
      </Can>} />
      <section className="panel overflow-hidden rounded-xl">
        <ListToolbar filters={filters.map(({ key, label, match }) => ({ key, label, count: data.items.filter(match).length }))} active={filter} onFilter={setFilter} query={query} onQuery={setQuery} placeholder="Nom, code, catégorie" />
        {visible.length ? <ul className="divide-y divide-slate-100">{visible.map((item) => (
          <li key={item.id} className="list-row flex items-center gap-3 px-3 py-2 sm:px-4">
            <button type="button" onClick={() => open(item)} disabled={!canManage} className="flex min-w-0 flex-1 items-center gap-3 text-left">
              <span className={`${item.imageUrl ? 'grid' : 'hidden sm:grid'} size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100 text-slate-400`}>{item.imageUrl ? <img src={item.imageUrl} alt="" className="size-full object-cover" /> : <Package className="size-4" />}</span>
              <span className="min-w-0 flex-1"><span className="line-clamp-2 text-sm font-semibold text-slate-950">{item.name}</span><span className="block truncate text-xs text-slate-500">{item.sku}{item.category ? ` · ${item.category.name}` : ''}</span></span>
            </button>
            <span className="hidden w-32 shrink-0 text-right text-xs text-slate-500 md:block">{item.cost ? `Marge ${formatMoney(item.price - item.cost)}` : ''}</span>
            <span className="flex shrink-0 flex-col items-end gap-0.5 sm:w-32"><span className="text-sm font-semibold tabular-nums text-slate-950">{formatMoney(item.price)}</span><StockBadge item={item} /></span>
            {canManage ? item.type === 'Product' ? <button type="button" onClick={() => setAdjusting(item)} className={`${buttonClass.icon} shrink-0`} aria-label={`Compter le stock de ${item.name}`} title="Compter le stock"><ClipboardCheck className="size-4" /></button> : <span className="hidden w-8 shrink-0 sm:block" /> : null}
          </li>
        ))}</ul> : <EmptyState icon={Package} title={data.items.length ? 'Aucun article dans cette vue' : 'Aucun article'} text={data.items.length ? 'Change de filtre ou de recherche.' : 'Ajoute ce que tu vends : un nom et un prix suffisent.'} />}
      </section>

      {editing ? <ItemForm key={editing.item?.id ?? 'new'} {...editing} data={data} onClose={() => setEditing(null)} /> : null}
      {adjusting ? <StockAdjustModal item={{ id: adjusting.id, name: adjusting.name, stock: adjusting.stock ?? 0 }} onClose={() => setAdjusting(null)} /> : null}
      {managing ? <CategoryManager categories={data.categories.map((category) => ({ id: category.id, name: category.name, type: category.type as ItemType, color: category.color ?? 'slate' }))} itemCounts={data.items.reduce<Record<string, number>>((counts, item) => { if (item.categoryId) counts[item.categoryId] = (counts[item.categoryId] ?? 0) + 1; return counts }, {})} onRenamed={() => router.refresh()} onDeleted={() => router.refresh()} onClose={() => setManaging(false)} /> : null}
    </main>
  )
}

function StockBadge({ item }: { item: Item }) {
  if (item.status !== 'Active') return <Badge>{item.status === 'Archived' ? 'Archivé' : 'En pause'}</Badge>
  if (item.type === 'Service') return <span className="text-xs text-slate-500">Service</span>
  if (isOut(item)) return <Badge tone="red">Rupture</Badge>
  return isLow(item) ? <Badge tone="amber">{item.stock} restant{item.stock! > 1 ? 's' : ''}</Badge> : <span className="text-xs text-slate-500">{item.stock} en stock</span>
}

// Premier code libre : compter les articles donnerait un doublon après une suppression.
function nextSku(items: Item[], type: ItemType) {
  const prefix = type === 'Product' ? 'PROD' : 'SERV'
  const highest = items.reduce((top, item) => Math.max(top, Number(item.sku.match(new RegExp(`^${prefix}-(\\d+)$`))?.[1] ?? 0)), 0)
  return `${prefix}-${String(highest + 1).padStart(4, '0')}`
}

function ItemForm({ item, type, data, onClose }: { item: Item | null; type: ItemType; data: Data; onClose: () => void }) {
  const router = useRouter()
  const { formatMoney } = useMoney()
  const { confirm } = useFeedback()
  const { run, pending } = useAction()
  const [price, setPrice] = React.useState(item ? String(item.price) : '')
  const [cost, setCost] = React.useState(item ? String(item.cost) : '')
  const [category, setCategory] = React.useState(item?.categoryId ?? '')
  const product = type === 'Product'
  const margin = (Number(price) || 0) - (Number(cost) || 0)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '').trim()
    const saved = await run(async () => {
      const categoryId = category === '__new' ? (await unwrap(createCatalogCategory({ name: text('categoryName'), type }))).id : category || undefined
      if (categoryId && category === '__new') setCategory(categoryId)
      const payload = {
        name: text('name'), sku: text('sku'), type, categoryId, price: Number(price) || 0, cost: Number(cost) || 0, wholesalePrice: item?.wholesalePrice ?? 0,
        description: text('description') || undefined, supplier: text('supplier') || undefined, imageUrl: text('imageUrl') || undefined, status: text('status') as 'Active', minStockLevel: product ? Number(text('minStockLevel')) || 0 : undefined,
      }
      return item ? unwrap(updateCatalogItem({ ...payload, itemId: item.id })) : unwrap(createCatalogItem({ ...payload, stock: product ? Number(text('stock')) || 0 : undefined }))
    }, item ? 'Article modifié.' : 'Article ajouté.')
    if (!saved) return
    onClose()
    router.refresh()
  }

  async function remove() {
    if (!item || !await confirm({ title: `Supprimer ${item.name} ?`, message: 'Il disparaît du catalogue ; les ventes déjà faites gardent son nom et son prix. Pour le garder sans le vendre, choisis plutôt « Archivé ».', confirmLabel: 'Supprimer', danger: true })) return
    if (!await run(() => unwrap(deleteCatalogItem({ itemId: item.id })), 'Article supprimé.')) return
    onClose()
    router.refresh()
  }

  return (
    <Modal title={item ? item.name : product ? 'Nouveau produit' : 'Nouveau service'} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 items-start gap-3">
        <Field label="Nom" className="col-span-2"><input name="name" required autoFocus defaultValue={item?.name} className={inputClass} /></Field>
        <Field label="Prix de vente"><MoneyInput value={price} onChange={setPrice} required /></Field>
        <Field label={product ? 'Prix d’achat' : 'Coût (facultatif)'} hint={Number(price) && Number(cost) ? `${margin < 0 ? 'Vente à perte' : 'Marge'} : ${formatMoney(Math.abs(margin))}, soit ${Math.round((margin / Number(price)) * 100)} %` : undefined}><MoneyInput value={cost} onChange={setCost} /></Field>
        {product ? <>
          {item ? <Field label="Stock actuel" hint="Se corrige avec « Compter le stock »."><input readOnly value={item.stock ?? 0} className={`${inputClass} text-slate-500`} /></Field> : <Field label="Stock de départ"><input name="stock" type="number" min="0" step="1" defaultValue={0} className={inputClass} /></Field>}
          <Field label="Alerte de stock à"><input name="minStockLevel" type="number" min="0" step="1" defaultValue={item?.minStockLevel ?? 5} className={inputClass} /></Field>
        </> : null}
        <Field label="Catégorie" className={category === '__new' ? '' : 'col-span-2'}><select value={category} onChange={(event) => setCategory(event.target.value)} className={inputClass}><option value="">Sans catégorie</option>{data.categories.filter((entry) => entry.type === type).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}<option value="__new">+ Nouvelle catégorie…</option></select></Field>
        {category === '__new' ? <Field label="Nom de la catégorie"><input name="categoryName" required className={inputClass} /></Field> : null}
        <details className="rounded-lg border border-slate-200 col-span-2">
          <summary className="px-3 py-2 text-sm font-medium text-slate-600">Plus d’options : code, photo, fournisseur…</summary>
          <div className="grid gap-3 border-t border-slate-200 p-3 sm:grid-cols-2">
            <Field label="Code article"><input name="sku" required defaultValue={item?.sku ?? nextSku(data.items, type)} className={inputClass} /></Field>
            <Field label="État"><select name="status" defaultValue={item?.status ?? 'Active'} className={inputClass}><option value="Active">En vente</option><option value="Draft">En pause</option><option value="Archived">Archivé</option></select></Field>
            {product ? <Field label="Fournisseur habituel" className="sm:col-span-2"><input name="supplier" list="fournisseurs-articles" defaultValue={item?.supplier ?? ''} className={inputClass} /><datalist id="fournisseurs-articles">{data.vendors.map((name) => <option key={name} value={name} />)}</datalist></Field> : null}
            <Field label="Description" className="sm:col-span-2"><textarea name="description" rows={2} defaultValue={item?.description ?? ''} className={inputClass} /></Field>
            <div className="sm:col-span-2"><ImageUploadField label="Photo" kind="product" name="imageUrl" defaultValue={item?.imageUrl ?? ''} /></div>
          </div>
        </details>
        <div className="col-span-2">
          <FormActions onCancel={onClose} pending={pending} submitLabel={item ? 'Enregistrer' : 'Ajouter'} />
          {item ? <button type="button" disabled={pending} onClick={() => void remove()} className="mt-2 inline-flex h-10 items-center gap-1.5 text-sm font-medium text-rose-600 hover:underline sm:-mt-9 sm:float-left sm:h-9"><Trash2 className="size-4" />Supprimer</button> : null}
        </div>
      </form>
    </Modal>
  )
}
