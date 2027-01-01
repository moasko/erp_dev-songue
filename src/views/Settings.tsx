'use client'

import { Copy, Download, KeyRound, Monitor, Pencil, Plus, Trash2, UserPlus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import * as React from 'react'
import { ImageUploadField } from '~/components/ImageUploadField'
import { Badge, Field, FormActions, Modal, PageHeader, buttonClass, inputClass, useAction, useFeedback } from '~/components/ui'
import { changePassword, confirmTotpSetup, disableTotp, revokeOtherSessions, revokeSession, startTotpSetup, updateMyName } from '~/server/actions/account'
import { createInvitation, createPasswordResetLink, createRole, deleteRole, removeMembership, revokeInvitation, updateCompanyProfile, updateMembership, updateModule, updateRole } from '~/server/actions/admin'
import type { getAccount, getAdministration } from '~/server/queries/settings'
import { unwrap } from '~/utils/action'
import { currencies, locales } from '~/utils/onboarding'

import { readRegime, taxRegimeKeys, taxRegimes } from '~/utils/tax'

type Account = Awaited<ReturnType<typeof getAccount>>
type Admin = Awaited<ReturnType<typeof getAdministration>>
type Member = Admin['users'][number]
type Role = Admin['roles'][number]

const tabs = [['account', 'Mon compte'], ['company', 'Entreprise'], ['members', 'Membres'], ['roles', 'Rôles'], ['modules', 'Fonctions']] as const
type Tab = (typeof tabs)[number][0]

const permissionLabels: Record<string, string> = {
  'customer.read': 'Voir les clients', 'customer.create': 'Ajouter des clients', 'customer.update': 'Modifier les clients', 'customer.delete': 'Supprimer des clients',
  'invoice.read': 'Voir devis et factures', 'invoice.create': 'Créer devis et factures', 'invoice.update': 'Modifier et encaisser', 'invoice.delete': 'Supprimer devis et factures',
  'pos.read': 'Voir les ventes en caisse', 'pos.sell': 'Encaisser en caisse', 'pos.manage': 'Corriger et rembourser des tickets',
  'inventory.read': 'Voir le catalogue et le stock', 'inventory.manage': 'Gérer le catalogue et le stock',
  'finance.read': 'Voir finance, achats et rapports', 'finance.manage': 'Gérer finance et achats', 'audit.read': 'Voir le journal d’activité',
  'employee.read': 'Voir l’équipe et les salaires', 'employee.create': 'Ajouter des employés', 'employee.update': 'Gérer employés, congés et présences', 'employee.delete': 'Supprimer des employés',
  'company.read': 'Voir l’entreprise', 'company.manage': 'Administrer l’entreprise, les membres et les rôles', 'module.enable': 'Activer des modules', 'module.disable': 'Désactiver des modules',
}
const date = (value: Date | string | null) => value ? new Date(value).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'Jamais'

export function SettingsView({ account, admin, initialTab }: { account: Account; admin: Admin | null; initialTab?: string }) {
  const [tab, setTab] = React.useState<Tab>(() => tabs.some(([key]) => key === initialTab) ? initialTab as Tab : 'account')
  return (
    <main className="mx-auto max-w-4xl px-4 py-4 sm:px-6">
      <PageHeader title="Paramètres" />
      {admin ? (
        <div role="tablist" aria-label="Paramètres" className="mb-4 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200">
          {tabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium ${tab === key ? 'border-primary text-primary-ink' : 'border-transparent text-slate-500 hover:text-slate-950'}`}>{label}</button>)}
        </div>
      ) : null}
      <div className="space-y-6">
        {!admin || tab === 'account' ? <AccountTab account={account} />
          : tab === 'company' ? <CompanyTab admin={admin} />
            : tab === 'members' ? <MembersTab admin={admin} />
              : tab === 'roles' ? <RolesTab admin={admin} /> : <ModulesTab admin={admin} />}
      </div>
    </main>
  )
}

function Section({ title, text, action, children }: { title: string; text?: string; action?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="panel rounded-xl p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-semibold text-slate-950">{title}</h2>{text ? <p className="mt-1 max-w-xl text-sm text-slate-500">{text}</p> : null}</div>
        {action}
      </div>
      {children ? <div className="mt-5">{children}</div> : null}
    </section>
  )
}

const reader = (event: React.FormEvent<HTMLFormElement>) => {
  event.preventDefault()
  const form = new FormData(event.currentTarget)
  return (name: string) => String(form.get(name) ?? '').trim()
}

function AccountTab({ account }: { account: Account }) {
  const router = useRouter()
  const { run, pending } = useAction()
  const { notify } = useFeedback()
  const [totp, setTotp] = React.useState<{ secret: string; uri: string } | null>(null)
  const [disabling, setDisabling] = React.useState(false)
  const done = (result: unknown) => { if (result) router.refresh(); return Boolean(result) }

  return (
    <>
      <Section title="Profil" text={account.email}>
        <form className="flex flex-wrap items-end gap-3" onSubmit={async (event) => { const text = reader(event); done(await run(() => unwrap(updateMyName({ name: text('name') })), 'Nom modifié.')) }}>
          <Field label="Nom" className="min-w-56 flex-1"><input name="name" required defaultValue={account.name} className={inputClass} /></Field>
          <button type="submit" disabled={pending} className={buttonClass.secondary}>Enregistrer</button>
        </form>
      </Section>

      <Section title="Mot de passe" text="Le changer déconnecte tes autres appareils.">
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (event) => {
          const target = event.currentTarget
          event.preventDefault()
          const form = new FormData(target)
          if (form.get('next') !== form.get('confirm')) { notify('Les deux mots de passe sont différents.', 'error'); return }
          if (done(await run(() => unwrap(changePassword({ currentPassword: String(form.get('current')), newPassword: String(form.get('next')) })), 'Mot de passe modifié.'))) target.reset()
        }}>
          <Field label="Mot de passe actuel" className="sm:col-span-2"><input name="current" type="password" autoComplete="current-password" required className={inputClass} /></Field>
          <Field label="Nouveau mot de passe" hint="10 caractères minimum."><input name="next" type="password" autoComplete="new-password" minLength={10} required className={inputClass} /></Field>
          <Field label="Confirmation"><input name="confirm" type="password" autoComplete="new-password" minLength={10} required className={inputClass} /></Field>
          <div className="sm:col-span-2"><button type="submit" disabled={pending} className={buttonClass.secondary}>Changer le mot de passe</button></div>
        </form>
      </Section>

      <Section title="Double authentification" text="Un code sur ton téléphone est demandé en plus du mot de passe." action={account.totpEnabled
        ? <button type="button" onClick={() => setDisabling(true)} className={buttonClass.secondary}>Désactiver</button>
        : <button type="button" disabled={pending} onClick={async () => { const setup = await run(() => unwrap(startTotpSetup())); if (setup) setTotp(setup) }} className={buttonClass.secondary}>Activer</button>}>
        {account.totpEnabled ? <Badge tone="green">Active</Badge> : null}
      </Section>

      <Section title="Appareils connectés" action={account.sessions.length > 1 ? <button type="button" disabled={pending} onClick={async () => { done(await run(() => unwrap(revokeOtherSessions()), 'Autres appareils déconnectés.')) }} className={buttonClass.secondary}>Déconnecter les autres</button> : undefined}>
        <ul className="divide-y divide-slate-100">
          {account.sessions.map((session) => (
            <li key={session.id} className="flex items-center gap-3 py-3 text-sm">
              <Monitor className="size-4 shrink-0 text-slate-400" />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-950">{describeDevice(session.userAgent)}</span><span className="block truncate text-xs text-slate-500">Depuis le {date(session.createdAt)}{session.ip ? ` · ${session.ip}` : ''}</span></span>
              {session.current ? <Badge tone="green">Cet appareil</Badge> : <button type="button" disabled={pending} onClick={async () => { done(await run(() => unwrap(revokeSession({ sessionId: session.id })), 'Appareil déconnecté.')) }} className={buttonClass.iconDanger} aria-label="Déconnecter cet appareil"><Trash2 className="size-3.5" /></button>}
            </li>
          ))}
        </ul>
      </Section>

      {totp ? (
        <Modal title="Activer la double authentification" size="sm" onClose={() => setTotp(null)}>
          <form onSubmit={async (event) => { const text = reader(event); if (done(await run(() => unwrap(confirmTotpSetup({ code: text('code') })), 'Double authentification active.'))) setTotp(null) }}>
            <ol className="mb-4 list-decimal space-y-2 pl-5 text-sm text-slate-600">
              <li>Ouvre Google Authenticator ou une application équivalente.</li>
              <li>Ajoute un compte avec cette clé, ou <a href={totp.uri} className="font-medium text-primary-ink underline">ouvre l’application</a> depuis ton téléphone.</li>
              <li>Saisis le code à 6 chiffres.</li>
            </ol>
            <CopyBox value={totp.secret} />
            <Field label="Code" className="mt-4"><input name="code" inputMode="numeric" autoComplete="one-time-code" required className={inputClass} /></Field>
            <FormActions onCancel={() => setTotp(null)} pending={pending} submitLabel="Activer" />
          </form>
        </Modal>
      ) : null}
      {disabling ? (
        <Modal title="Désactiver la double authentification" size="sm" onClose={() => setDisabling(false)}>
          <form onSubmit={async (event) => { const text = reader(event); if (done(await run(() => unwrap(disableTotp({ code: text('code') })), 'Double authentification désactivée.'))) setDisabling(false) }}>
            <p className="mb-4 text-sm text-slate-600">Ton compte ne sera plus protégé que par son mot de passe.</p>
            <Field label="Code actuel"><input name="code" inputMode="numeric" autoComplete="one-time-code" required autoFocus className={inputClass} /></Field>
            <FormActions onCancel={() => setDisabling(false)} pending={pending} submitLabel="Désactiver" />
          </form>
        </Modal>
      ) : null}
    </>
  )
}

function describeDevice(agent: string | null) {
  if (!agent) return 'Appareil inconnu'
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Navigateur'
  const system = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : ''
  return system ? `${browser} sur ${system}` : browser
}

function CopyBox({ value }: { value: string }) {
  const { notify } = useFeedback()
  return (
    <div className="flex items-center gap-2 rounded-lg bg-slate-100 p-3">
      <code className="min-w-0 flex-1 break-all text-sm text-slate-950">{value}</code>
      <button type="button" className={buttonClass.icon} aria-label="Copier" onClick={async () => {
        try { await navigator.clipboard.writeText(value); notify('Copié.') } catch { notify('Copie impossible : sélectionne le texte.', 'error') }
      }}><Copy className="size-3.5" /></button>
    </div>
  )
}

function CompanyTab({ admin }: { admin: Admin }) {
  const router = useRouter()
  const { run, pending } = useAction()
  const { company } = admin
  return (
    <>
    <Section title="Entreprise" text="Ces informations figurent sur tes devis, factures et tickets.">
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (event) => {
        const text = reader(event)
        const result = await run(() => unwrap(updateCompanyProfile({
          name: text('name'), legalName: text('legalName'), phone: text('phone'), email: text('email'), address: text('address'), taxId: text('taxId'), website: text('website'),
          logoUrl: text('logoUrl'), currency: text('currency'), locale: text('locale'), taxRegime: readRegime(text('taxRegime')),
        })), 'Entreprise mise à jour.')
        if (result) router.refresh()
      }}>
        <Field label="Nom"><input name="name" required defaultValue={company.name} className={inputClass} /></Field>
        <Field label="Raison sociale"><input name="legalName" defaultValue={company.legalName} className={inputClass} /></Field>
        <Field label="Téléphone"><input name="phone" type="tel" defaultValue={company.phone} className={inputClass} /></Field>
        <Field label="E-mail"><input name="email" type="email" defaultValue={company.email} className={inputClass} /></Field>
        <Field label="Adresse" className="sm:col-span-2"><input name="address" defaultValue={company.address} className={inputClass} /></Field>
        <Field label="NCC / RCCM" hint="Numéro de compte contribuable, imprimé sur tes documents."><input name="taxId" defaultValue={company.taxId} className={inputClass} /></Field>
        <Field label="Régime fiscal (Côte d’Ivoire)" hint="Seuls les régimes réels facturent la TVA. En cas de doute, demande à ton comptable ou à ton centre des impôts."><select name="taxRegime" defaultValue={company.taxRegime} className={inputClass}><option value="">Je ne sais pas encore</option>{taxRegimeKeys.map((key) => <option key={key} value={key}>{taxRegimes[key].label}, {taxRegimes[key].range}</option>)}</select></Field>
        <Field label="Site web"><input name="website" type="url" placeholder="https://" defaultValue={company.website} className={inputClass} /></Field>
        <Field label="Devise" hint="Les montants déjà saisis ne sont pas convertis."><select name="currency" defaultValue={company.currency} className={inputClass}>{currencies.map((entry) => <option key={entry.code} value={entry.code}>{entry.label}</option>)}</select></Field>
        <Field label="Format des montants"><select name="locale" defaultValue={company.locale} className={inputClass}>{locales.map((entry) => <option key={entry.code} value={entry.code}>{entry.label}</option>)}</select></Field>
        <div className="sm:col-span-2"><ImageUploadField label="Logo" kind="logo" name="logoUrl" defaultValue={company.logoUrl} /></div>
        <div className="sm:col-span-2"><button type="submit" disabled={pending} className={buttonClass.primary}>Enregistrer</button></div>
      </form>
    </Section>
    {admin.isOwner ? (
      <Section
        title="Copie de tes données"
        text="Clients, ventes, achats, stock, argent et équipe dans un seul fichier, sans mot de passe. Garde-le en lieu sûr : il contient des informations privées. Il ne remplace pas la sauvegarde de la base."
        action={<a href="/api/export" download className={buttonClass.secondary}><Download className="size-4" />Télécharger</a>}
      />
    ) : null}
    </>
  )
}

function MembersTab({ admin }: { admin: Admin }) {
  const router = useRouter()
  const { run, pending } = useAction()
  const { confirm } = useFeedback()
  const [inviting, setInviting] = React.useState(false)
  const [editing, setEditing] = React.useState<Member | null>(null)
  const [link, setLink] = React.useState<{ title: string; url: string; note: string } | null>(null)
  const assignable = admin.roles.filter((role) => role.systemKey !== 'owner' || admin.isOwner)

  return (
    <>
      <Section title="Membres" action={<button type="button" onClick={() => setInviting(true)} className={buttonClass.primary}><UserPlus className="size-4" />Inviter</button>}>
        <ul className="divide-y divide-slate-100">
          {admin.users.map((member) => (
            <li key={member.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-52 flex-1"><p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-950">{member.name}{member.userId === admin.currentUserId ? <Badge>Toi</Badge> : null}{member.status !== 'ACTIVE' ? <Badge tone="red">Suspendu</Badge> : null}</p><p className="text-xs text-slate-500">{member.email} · {member.isOwner ? 'Propriétaire' : member.roles.join(', ')} · Dernière connexion : {date(member.lastLoginAt)}</p></div>
              {!member.isOwner ? (
                <div className="flex gap-2">
                  {member.status === 'ACTIVE' ? <button type="button" disabled={pending} className={buttonClass.icon} aria-label={`Lien de mot de passe pour ${member.name}`} title="Lien pour changer le mot de passe" onClick={async () => {
                    if (!await confirm({ title: 'Créer un lien de mot de passe ?', message: `Ce lien permettra à ${member.name} de choisir un nouveau mot de passe.`, confirmLabel: 'Créer le lien' })) return
                    const result = await run(() => unwrap(createPasswordResetLink({ membershipId: member.id })))
                    if (result) setLink({ title: 'Lien de mot de passe', url: `${location.origin}${result.resetPath}`, note: `${result.delivered ? 'Envoyé par e-mail. ' : ''}Valable ${result.expiresInMinutes} minutes, une seule fois. Transmets-le uniquement à ${member.name}.` })
                  }}><KeyRound className="size-3.5" /></button> : null}
                  <button type="button" onClick={() => setEditing(member)} className={buttonClass.icon} aria-label={`Modifier ${member.name}`}><Pencil className="size-3.5" /></button>
                  {member.userId !== admin.currentUserId ? <button type="button" disabled={pending} className={buttonClass.iconDanger} aria-label={`Retirer ${member.name}`} onClick={async () => {
                    if (!await confirm({ title: `Retirer ${member.name} ?`, message: 'Son accès est coupé tout de suite. Ses ventes et ses actions restent dans l’historique.', confirmLabel: 'Retirer', danger: true })) return
                    if (await run(() => unwrap(removeMembership({ membershipId: member.id })), 'Membre retiré.')) router.refresh()
                  }}><Trash2 className="size-3.5" /></button> : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>
      {admin.invitations.length ? (
        <Section title="Invitations en attente">
          <ul className="divide-y divide-slate-100">{admin.invitations.map((invitation) => (
            <li key={invitation.id} className="flex items-center justify-between gap-3 py-3 text-sm"><span><span className="block font-medium text-slate-950">{invitation.email}</span><span className="text-xs text-slate-500">{invitation.roleName} · expire le {date(invitation.expiresAt)}</span></span><button type="button" disabled={pending} onClick={async () => { if (await run(() => unwrap(revokeInvitation({ invitationId: invitation.id })), 'Invitation annulée.')) router.refresh() }} className={buttonClass.secondary}>Annuler</button></li>
          ))}</ul>
        </Section>
      ) : null}

      {inviting ? (
        <Modal title="Inviter un membre" size="sm" onClose={() => setInviting(false)}>
          <form className="grid gap-4" onSubmit={async (event) => {
            const text = reader(event)
            const email = text('email')
            const result = await run(() => unwrap(createInvitation({ email, roleId: text('roleId') })))
            if (!result) return
            setInviting(false); router.refresh()
            setLink({ title: 'Invitation créée', url: `${location.origin}${result.invitePath}`, note: `${result.delivered ? `Envoyée à ${email}.` : `Aucun e-mail n’est parti : transmets ce lien à ${email}.`} Il est valable 7 jours et ne sera plus affiché.` })
          }}>
            <Field label="E-mail"><input name="email" type="email" required autoFocus className={inputClass} /></Field>
            <Field label="Rôle"><select name="roleId" defaultValue={assignable.find((role) => role.systemKey === 'cashier')?.id} className={inputClass}>{assignable.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></Field>
            <FormActions onCancel={() => setInviting(false)} pending={pending} submitLabel="Inviter" />
          </form>
        </Modal>
      ) : null}
      {editing ? (
        <Modal title={`Accès de ${editing.name}`} size="sm" onClose={() => setEditing(null)}>
          <form className="grid gap-4" onSubmit={async (event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const roleIds = form.getAll('roleIds').map(String)
            const result = await run(async () => {
              if (!roleIds.length) throw new Error('Choisis au moins un rôle.')
              return unwrap(updateMembership({ membershipId: editing.id, roleIds, status: form.get('suspended') ? 'SUSPENDED' : 'ACTIVE' }))
            }, 'Accès modifié.')
            if (result) { setEditing(null); router.refresh() }
          }}>
            <fieldset><legend className="mb-2 text-xs font-medium text-slate-500">Rôles</legend><div className="space-y-2">{assignable.map((role) => <label key={role.id} className="flex items-start gap-3 text-sm"><input type="checkbox" name="roleIds" value={role.id} defaultChecked={editing.roleIds.includes(role.id)} className="mt-0.5 size-4 accent-(--primary)" /><span><span className="font-medium text-slate-950">{role.name}</span><span className="block text-xs text-slate-500">{role.description}</span></span></label>)}</div></fieldset>
            {editing.userId !== admin.currentUserId ? <label className="flex items-center gap-3 border-t border-slate-100 pt-4 text-sm"><input type="checkbox" name="suspended" defaultChecked={editing.status !== 'ACTIVE'} className="size-4 accent-(--primary)" />Suspendre l’accès</label> : null}
            <FormActions onCancel={() => setEditing(null)} pending={pending} />
          </form>
        </Modal>
      ) : null}
      {link ? <Modal title={link.title} size="sm" onClose={() => setLink(null)}><p className="mb-3 text-sm text-slate-600">{link.note}</p><CopyBox value={link.url} /></Modal> : null}
    </>
  )
}

function RolesTab({ admin }: { admin: Admin }) {
  const router = useRouter()
  const { run, pending } = useAction()
  const { confirm } = useFeedback()
  const [editing, setEditing] = React.useState<Role | 'new' | null>(null)
  const role = editing === 'new' ? null : editing
  return (
    <>
      <Section title="Rôles" text="Un rôle regroupe les droits donnés à un membre. Les rôles fournis ne se modifient pas." action={<button type="button" onClick={() => setEditing('new')} className={buttonClass.primary}><Plus className="size-4" />Nouveau rôle</button>}>
        <ul className="divide-y divide-slate-100">{admin.roles.map((entry) => (
          <li key={entry.id} className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-950">{entry.name}</p><p className="text-xs text-slate-500">{[entry.description, `${entry.users} membre${entry.users > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}</p></div>
            {!entry.systemKey ? <div className="flex gap-2"><button type="button" onClick={() => setEditing(entry)} className={buttonClass.icon} aria-label={`Modifier ${entry.name}`}><Pencil className="size-3.5" /></button><button type="button" disabled={pending} className={buttonClass.iconDanger} aria-label={`Supprimer ${entry.name}`} onClick={async () => {
              if (!await confirm({ title: 'Supprimer ce rôle ?', message: `« ${entry.name} » sera supprimé.`, confirmLabel: 'Supprimer', danger: true })) return
              if (await run(() => unwrap(deleteRole({ roleId: entry.id })), 'Rôle supprimé.')) router.refresh()
            }}><Trash2 className="size-3.5" /></button></div> : null}
          </li>
        ))}</ul>
      </Section>
      {editing ? (
        <Modal title={role ? `Modifier ${role.name}` : 'Nouveau rôle'} onClose={() => setEditing(null)}>
          <form className="grid gap-4" onSubmit={async (event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const payload = { name: String(form.get('name')), description: String(form.get('description')), permissionKeys: form.getAll('permissions').map(String) }
            if (await run(() => role ? unwrap(updateRole({ ...payload, roleId: role.id })) : unwrap(createRole(payload)), 'Rôle enregistré.')) { setEditing(null); router.refresh() }
          }}>
            <Field label="Nom"><input name="name" required autoFocus defaultValue={role?.name} className={inputClass} /></Field>
            <Field label="Description"><input name="description" defaultValue={role?.description} className={inputClass} /></Field>
            <div className="grid gap-5 sm:grid-cols-2">{admin.modules.map((module) => {
              const permissions = admin.permissions.filter((permission) => permission.moduleKey === module.key)
              return permissions.length ? <fieldset key={module.key}><legend className="mb-2 text-sm font-semibold text-slate-950">{module.name}</legend><div className="space-y-1.5">{permissions.map((permission) => <label key={permission.key} className="flex items-start gap-2 text-sm text-slate-600"><input type="checkbox" name="permissions" value={permission.key} defaultChecked={role?.permissions.includes(permission.key)} className="mt-0.5 size-4 accent-(--primary)" />{permissionLabels[permission.key] ?? permission.key}</label>)}</div></fieldset> : null
            })}</div>
            <FormActions onCancel={() => setEditing(null)} pending={pending} />
          </form>
        </Modal>
      ) : null}
    </>
  )
}

function ModulesTab({ admin }: { admin: Admin }) {
  const router = useRouter()
  const { run, pending } = useAction()
  return (
    <Section title="Fonctions" text="Garde seulement ce dont DevSongue a besoin. Une fonction éteinte quitte le menu pour tout le monde ; ses données sont conservées.">
      <ul className="divide-y divide-slate-100">{admin.modules.filter((module) => module.key !== 'settings').map((module) => (
        <li key={module.key}><label className="flex items-center justify-between gap-4 py-3 text-sm font-medium text-slate-950">{module.name}<input type="checkbox" checked={module.enabled} disabled={pending} onChange={async (event) => { if (await run(() => unwrap(updateModule({ moduleKey: module.key, enabled: event.target.checked })), event.target.checked ? 'Fonction activée.' : 'Fonction éteinte.')) router.refresh() }} className="size-5 accent-(--primary)" /></label></li>
      ))}</ul>
    </Section>
  )
}
