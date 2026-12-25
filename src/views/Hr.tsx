'use client'

import { CalendarDays, Check, HandCoins, Plus, Trash2, Undo2, UserCheck, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import * as React from 'react'
import { Badge, EmptyState, Field, FormActions, Modal, MoneyInput, PageHeader, StatCard, buttonClass, inputClass, useAction, useFeedback } from '~/components/ui'
import { useMoney } from '~/context/CompanyContext'
import { cancelPayroll, createLeaveRequest, decideLeaveRequest, deleteLeaveRequest, payEmployee, saveAttendance } from '~/server/actions/hr'
import type { getAttendance, getHrOverview, getLeaves, getPayroll } from '~/server/queries/hr'
import { unwrap } from '~/utils/action'
import { downloadCsv } from '~/utils/csvExport'
import { useUrlIntent } from '~/utils/hooks'

type Overview = Awaited<ReturnType<typeof getHrOverview>>
type Leaves = Awaited<ReturnType<typeof getLeaves>>
type Leave = Leaves['leaves'][number]
type Attendance = Awaited<ReturnType<typeof getAttendance>>
type Payroll = Awaited<ReturnType<typeof getPayroll>>

const shell = 'mx-auto max-w-7xl px-4 py-4 sm:px-6'
const leaveTypes = { Annual: 'Congé annuel', Sick: 'Maladie', Maternity: 'Maternité', Unpaid: 'Sans solde', Other: 'Autre' }
const leaveStatuses = { Pending: ['En attente', 'amber'], Approved: ['Accordé', 'green'], Rejected: ['Refusé', 'red'] } as const
const attendanceLabels = { Present: 'Présent', Late: 'En retard', Absent: 'Absent', Leave: 'En congé' }
type AttendanceStatus = keyof typeof attendanceLabels

// Dates de congé enregistrées à minuit UTC : les lire en UTC évite un décalage d'un jour.
const calendarDay = (value: Date | string) => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const monthName = (period: string) => new Date(`${period}-01T00:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
const fullName = (employee: { firstName: string; lastName: string }) => `${employee.firstName} ${employee.lastName}`

export function HrOverviewView({ data }: { data: Overview }) {
  const { formatMoney } = useMoney()
  const present = (data.attendance.Present ?? 0) + (data.attendance.Late ?? 0)
  const recorded = Object.values(data.attendance).reduce((sum, count) => sum + count, 0)
  return (
    <main className={shell}>
      <PageHeader title="Équipe" description="Effectif, présences du jour, congés et paie du mois." />
      <div className="stat-grid">
        <StatCard title="Effectif" value={String(data.headcount)} />
        <StatCard title="Présents aujourd’hui" value={recorded ? `${present} sur ${recorded}` : 'À saisir'} />
        <StatCard title="Salaires mensuels" value={formatMoney(data.monthlySalaries)} />
        <StatCard title={`Payé en ${monthName(data.payroll.period)}`} value={formatMoney(data.payroll.paid)} detail={`${data.payroll.count} salaire${data.payroll.count > 1 ? 's' : ''}`} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Panel title="Congés à valider" href="/hr/leaves">{data.pendingLeaves.length ? data.pendingLeaves.map((leave) => <Row key={leave.id} title={fullName(leave.employee)} text={`${calendarDay(leave.startDate)} au ${calendarDay(leave.endDate)}`} />) : <Nothing>Aucune demande en attente.</Nothing>}</Panel>
        <Panel title="Absents pour congé" href="/hr/leaves">{data.onLeave.length ? data.onLeave.map((leave) => <Row key={leave.id} title={fullName(leave.employee)} text={`Jusqu’au ${calendarDay(leave.endDate)}`} />) : <Nothing>Personne n’est en congé.</Nothing>}</Panel>
        <Panel title="Par service" href="/hr/employees">{data.departments.length ? data.departments.map((row) => <Row key={row.name} title={row.name} text={`${row.count} personne${row.count > 1 ? 's' : ''}`} />) : <Nothing>Aucun employé.</Nothing>}</Panel>
      </div>
    </main>
  )
}

function Panel({ title, href, children }: { title: string; href: string; children: React.ReactNode }) {
  return <section className="panel overflow-hidden rounded-xl"><div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5"><h2 className="font-semibold text-slate-950">{title}</h2><Link href={href} className="text-sm font-medium text-primary-ink hover:underline">Ouvrir</Link></div><div className="divide-y divide-slate-100">{children}</div></section>
}
const Row = ({ title, text }: { title: string; text: string }) => <div className="px-4 py-2.5"><p className="text-sm font-medium text-slate-950">{title}</p><p className="text-xs text-slate-500">{text}</p></div>
const Nothing = ({ children }: { children: React.ReactNode }) => <p className="px-5 py-6 text-sm text-slate-500">{children}</p>

export function LeavesView({ data }: { data: Leaves }) {
  const router = useRouter()
  const { run, pending } = useAction()
  const { confirm } = useFeedback()
  const [adding, setAdding] = React.useState(false)
  const [status, setStatus] = React.useState('all')
  useUrlIntent({ onNew: () => setAdding(true) })
  const visible = data.leaves.filter((leave) => status === 'all' || leave.status === status)

  async function decide(leave: Leave, next: 'Approved' | 'Rejected' | 'Pending') {
    if (await run(() => unwrap(decideLeaveRequest({ leaveId: leave.id, status: next })), next === 'Approved' ? 'Congé accordé.' : next === 'Rejected' ? 'Congé refusé.' : 'Décision annulée.')) router.refresh()
  }
  async function remove(leave: Leave) {
    if (!await confirm({ title: 'Supprimer ce congé ?', message: `La demande de ${fullName(leave.employee)} sera supprimée.`, confirmLabel: 'Supprimer', danger: true })) return
    if (await run(() => unwrap(deleteLeaveRequest({ leaveId: leave.id })), 'Congé supprimé.')) router.refresh()
  }

  return (
    <main className={shell}>
      <PageHeader title="Congés" description="Demandes d’absence de l’équipe." actions={data.canManage ? <button type="button" disabled={!data.employees.length} onClick={() => setAdding(true)} className={buttonClass.primary}><Plus className="size-4" />Nouvelle demande</button> : null} />
      <section className="panel overflow-hidden rounded-xl">
        <div className="border-b border-slate-200 p-3"><select aria-label="Filtrer par statut" value={status} onChange={(event) => setStatus(event.target.value)} className={`${inputClass} sm:w-52`}><option value="all">Toutes les demandes</option>{Object.entries(leaveStatuses).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}</select></div>
        {visible.length ? <ul className="divide-y divide-slate-100">{visible.map((leave) => {
          const [label, tone] = leaveStatuses[leave.status as keyof typeof leaveStatuses] ?? [leave.status, 'slate']
          return (
            <li key={leave.id} className="list-row flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-2.5">
              <div className="min-w-56 flex-1"><p className="flex items-center gap-2 font-semibold text-slate-950">{fullName(leave.employee)}<Badge tone={tone}>{label}</Badge></p><p className="text-xs text-slate-500">{[leaveTypes[leave.type as keyof typeof leaveTypes] ?? leave.type, leave.reason].filter(Boolean).join(' · ')}</p></div>
              <p className="text-sm text-slate-600">{calendarDay(leave.startDate)} au {calendarDay(leave.endDate)}<span className="block text-xs text-slate-500">{leave.days} jour{leave.days > 1 ? 's' : ''}</span></p>
              {data.canManage ? <div className="flex gap-2">
                {leave.status === 'Pending' ? <><button type="button" disabled={pending} onClick={() => void decide(leave, 'Approved')} className={`${buttonClass.secondary} h-8 px-3`}><Check className="size-4" />Accorder</button><button type="button" disabled={pending} onClick={() => void decide(leave, 'Rejected')} className={`${buttonClass.secondary} h-8 px-3`}><X className="size-4" />Refuser</button></>
                  : <button type="button" disabled={pending} onClick={() => void decide(leave, 'Pending')} className={buttonClass.icon} aria-label="Annuler la décision" title="Annuler la décision"><Undo2 className="size-3.5" /></button>}
                <button type="button" disabled={pending} onClick={() => void remove(leave)} className={buttonClass.iconDanger} aria-label={`Supprimer le congé de ${fullName(leave.employee)}`}><Trash2 className="size-3.5" /></button>
              </div> : null}
            </li>
          )
        })}</ul> : <EmptyState icon={CalendarDays} title={data.leaves.length ? 'Aucune demande avec ce statut' : 'Aucun congé enregistré'} text={data.employees.length ? undefined : 'Ajoute d’abord des employés.'} />}
      </section>
      {adding ? (
        <Modal title="Nouvelle demande de congé" onClose={() => setAdding(false)}>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const text = (name: string) => String(form.get(name) ?? '')
            if (!(await run(() => unwrap(createLeaveRequest({ employeeId: text('employee'), type: text('type') as 'Annual', startDate: text('start'), endDate: text('end'), reason: text('reason') })), 'Demande enregistrée.'))) return
            setAdding(false); router.refresh()
          }}>
            <Field label="Employé"><select name="employee" required className={inputClass}>{data.employees.map((employee) => <option key={employee.id} value={employee.id}>{fullName(employee)}</option>)}</select></Field>
            <Field label="Type"><select name="type" className={inputClass}>{Object.entries(leaveTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
            <Field label="Premier jour"><input name="start" type="date" required className={inputClass} /></Field>
            <Field label="Dernier jour"><input name="end" type="date" required className={inputClass} /></Field>
            <Field label="Motif" className="sm:col-span-2"><input name="reason" className={inputClass} /></Field>
            <div className="sm:col-span-2"><FormActions onCancel={() => setAdding(false)} pending={pending} /></div>
          </form>
        </Modal>
      ) : null}
    </main>
  )
}

export function AttendanceView({ data }: { data: Attendance }) {
  const router = useRouter()
  const { run, pending } = useAction()
  const [rows, setRows] = React.useState(data.rows)
  const change = (id: string, patch: { status?: string; note?: string }) => setRows((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row))
  const count = (status: string) => rows.filter((row) => row.status === status).length
  return (
    <main className={shell}>
      <PageHeader title="Présences" description={data.recorded ? 'Présences déjà enregistrées pour ce jour.' : 'Pas encore enregistrées pour ce jour.'} actions={<input type="date" aria-label="Jour" value={data.day} onChange={(event) => { if (event.target.value) router.push(`/hr/attendances?day=${event.target.value}`) }} className={`${inputClass} w-44`} />} />
      <section className="panel overflow-hidden rounded-xl">
        {rows.length ? <>
          <ul className="divide-y divide-slate-100">{rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <div className="min-w-48 flex-1"><p className="text-sm font-semibold text-slate-950">{fullName(row)}</p><p className="text-xs text-slate-500">{row.position}</p></div>
              <div role="group" aria-label={`Présence de ${fullName(row)}`} className="flex rounded-lg border border-slate-200 p-1">{(Object.entries(attendanceLabels) as Array<[AttendanceStatus, string]>).map(([key, label]) => <button key={key} type="button" disabled={!data.canManage} aria-pressed={row.status === key} onClick={() => change(row.id, { status: key })} className={`h-8 rounded-md px-3 text-xs font-medium ${row.status === key ? 'bg-primary-soft text-primary-ink' : 'text-slate-500 hover:bg-slate-100'}`}>{label}</button>)}</div>
              <input aria-label={`Note pour ${fullName(row)}`} placeholder="Note" value={row.note} disabled={!data.canManage} onChange={(event) => change(row.id, { note: event.target.value })} className={`${inputClass} sm:w-56`} />
            </li>
          ))}</ul>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-2.5">
            <p className="text-sm text-slate-500">{count('Present')} présents, {count('Late')} en retard, {count('Absent')} absents, {count('Leave')} en congé</p>
            {data.canManage ? <button type="button" disabled={pending} className={buttonClass.primary} onClick={async () => { if (await run(() => unwrap(saveAttendance({ date: data.day, entries: rows.map((row) => ({ employeeId: row.id, status: row.status as AttendanceStatus, note: row.note })) })), 'Présences enregistrées.')) router.refresh() }}>{pending ? 'Enregistrement…' : 'Enregistrer la journée'}</button> : null}
          </div>
        </> : <EmptyState icon={UserCheck} title="Aucun employé" text="Ajoute ton équipe pour suivre les présences." />}
      </section>
    </main>
  )
}

export function PayrollView({ data }: { data: Payroll }) {
  const router = useRouter()
  const { formatMoney } = useMoney()
  const { run, pending } = useAction()
  const { confirm } = useFeedback()
  const [paying, setPaying] = React.useState<Payroll['rows'][number] | null>(null)
  const paid = data.rows.filter((row) => row.payment)
  const remaining = data.rows.filter((row) => !row.payment)
  return (
    <main className={shell}>
      <PageHeader title="Paie" description={`Salaires de ${monthName(data.period)}.`} actions={<>
        <input type="month" aria-label="Mois" value={data.period} onChange={(event) => { if (event.target.value) router.push(`/hr/payrolls?period=${event.target.value}`) }} className={`${inputClass} w-44`} />
        <button type="button" disabled={!paid.length} className={buttonClass.secondary} onClick={() => downloadCsv(`paie-${data.period}.csv`, paid, [
          { header: 'Employé', value: (row) => row.name }, { header: 'Poste', value: (row) => row.position }, { header: 'Salaire', value: (row) => row.payment!.baseSalary }, { header: 'Prime', value: (row) => row.payment!.bonus },
          { header: 'Retenue', value: (row) => row.payment!.deduction }, { header: 'Net payé', value: (row) => row.payment!.netAmount }, { header: 'Compte', value: (row) => row.payment!.transaction?.account.name },
        ])}>Exporter</button>
      </>} />
      <div className="stat-grid">
        <StatCard title="Payé" value={formatMoney(paid.reduce((sum, row) => sum + row.payment!.netAmount, 0))} detail={`${paid.length} sur ${data.rows.length}`} />
        <StatCard title="Reste à payer" value={formatMoney(remaining.reduce((sum, row) => sum + row.salary, 0))} detail="Hors primes et retenues" />
        <StatCard title="Primes versées" value={formatMoney(paid.reduce((sum, row) => sum + row.payment!.bonus, 0))} />
      </div>
      <section className="panel overflow-hidden rounded-xl">
        {data.rows.length ? <ul className="divide-y divide-slate-100">{data.rows.map((row) => (
          <li key={row.id} className="list-row flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
            <div className="min-w-48 flex-1"><p className="flex items-center gap-2 font-semibold text-slate-950">{row.name}{row.payment ? <Badge tone="green">Payé</Badge> : <Badge tone="amber">À payer</Badge>}</p><p className="text-xs text-slate-500">{row.position}{row.payment?.note ? ` · ${row.payment.note}` : ''}</p></div>
            <p className="text-right text-sm"><span className="font-semibold tabular-nums text-slate-950">{formatMoney(row.payment?.netAmount ?? row.salary)}</span>{row.payment ? <span className="block text-xs text-slate-500">{[row.payment.bonus ? `prime ${formatMoney(row.payment.bonus)}` : '', row.payment.deduction ? `retenue ${formatMoney(row.payment.deduction)}` : '', row.payment.transaction?.account.name].filter(Boolean).join(' · ')}</span> : null}</p>
            {data.canPay ? row.payment
              ? <button type="button" disabled={pending} className={`${buttonClass.secondary} h-8 px-3`} onClick={async () => {
                if (!await confirm({ title: 'Annuler ce paiement ?', message: `${formatMoney(row.payment!.netAmount)} seront remis sur le compte et la dépense sera supprimée.`, confirmLabel: 'Annuler le paiement', danger: true })) return
                if (await run(() => unwrap(cancelPayroll({ paymentId: row.payment!.id })), 'Paiement annulé.')) router.refresh()
              }}>Annuler</button>
              : <button type="button" onClick={() => setPaying(row)} className={`${buttonClass.primary} h-8 px-3`}>Payer</button> : null}
          </li>
        ))}</ul> : <EmptyState icon={HandCoins} title="Aucun employé" text="Ajoute ton équipe pour enregistrer les salaires." />}
      </section>
      {paying ? <PayModal row={paying} data={data} onClose={() => setPaying(null)} /> : null}
    </main>
  )
}

function PayModal({ row, data, onClose }: { row: Payroll['rows'][number]; data: Payroll; onClose: () => void }) {
  const router = useRouter()
  const { formatMoney } = useMoney()
  const { run, pending } = useAction()
  const [base, setBase] = React.useState(String(row.salary))
  const [bonus, setBonus] = React.useState('')
  const [deduction, setDeduction] = React.useState('')
  const net = Number(base) + Number(bonus) - Number(deduction)
  return (
    <Modal title={`Payer ${row.name}`} description={monthName(data.period)} onClose={onClose}>
      {data.accounts.length ? <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        if (!(await run(() => unwrap(payEmployee({ employeeId: row.id, accountId: String(form.get('account')), period: data.period, baseSalary: Number(base), bonus: Number(bonus), deduction: Number(deduction), note: String(form.get('note')) })), 'Salaire payé.'))) return
        onClose(); router.refresh()
      }}>
        <Field label="Salaire"><MoneyInput value={base} onChange={setBase} required /></Field>
        <Field label="Payé depuis"><select name="account" className={inputClass}>{data.accounts.map((account) => <option key={account.id} value={account.id}>{account.name} ({formatMoney(account.balance)})</option>)}</select></Field>
        <Field label="Prime"><MoneyInput value={bonus} onChange={setBonus} placeholder="0" /></Field>
        <Field label="Retenue"><MoneyInput value={deduction} onChange={setDeduction} placeholder="0" /></Field>
        <Field label="Note" className="sm:col-span-2"><input name="note" className={inputClass} /></Field>
        <p className="flex justify-between text-lg font-semibold text-slate-950 sm:col-span-2"><span>Net à payer</span><span className="tabular-nums">{formatMoney(net)}</span></p>
        <div className="sm:col-span-2"><FormActions onCancel={onClose} pending={pending} submitLabel="Enregistrer le paiement" /></div>
      </form> : <p className="text-sm text-slate-600">Crée d’abord un compte dans <Link href="/finance/bank-accounts" className="font-medium text-primary-ink underline">Finance, Comptes</Link>.</p>}
    </Modal>
  )
}
