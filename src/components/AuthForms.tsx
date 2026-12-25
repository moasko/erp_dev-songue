'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import * as React from 'react'
import { acceptInvitation, installDevSongue, login, requestPasswordReset, resetPassword } from '~/server/actions/auth'
import { unwrap } from '~/utils/action'
import { currencies } from '~/utils/onboarding'
import { Field, buttonClass, errorMessage, inputClass } from './ui'

function useSubmit(handler: (text: (name: string) => string) => Promise<void>) {
  const [error, setError] = React.useState('')
  const [pending, setPending] = React.useState(false)
  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setError(''); setPending(true)
    try { await handler((name) => String(form.get(name) ?? '')) } catch (failure) { setError(errorMessage(failure)) } finally { setPending(false) }
  }
  return { error, pending, onSubmit }
}

const ErrorText = ({ children }: { children: string }) => children ? <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{children}</p> : null

export function LoginForm() {
  const router = useRouter()
  const [needsTotp, setNeedsTotp] = React.useState(false)
  const { error, pending, onSubmit } = useSubmit(async (text) => {
    const result = await unwrap(login({ email: text('email'), password: text('password'), totpCode: text('totpCode') || undefined }))
    if (result.needsTotp) { setNeedsTotp(true); return }
    router.replace('/dashboard'); router.refresh()
  })
  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <h1 className="text-xl font-semibold text-slate-950">Connexion</h1>
      <Field label="E-mail"><input name="email" type="email" autoComplete="username" required autoFocus className={inputClass} /></Field>
      <Field label="Mot de passe"><input name="password" type="password" autoComplete="current-password" required className={inputClass} /></Field>
      {needsTotp ? <Field label="Code de vérification" hint="Les 6 chiffres affichés par ton application."><input name="totpCode" inputMode="numeric" autoComplete="one-time-code" required autoFocus className={inputClass} /></Field> : null}
      <ErrorText>{error}</ErrorText>
      <button type="submit" disabled={pending} className={buttonClass.primary}>{pending ? 'Connexion…' : 'Se connecter'}</button>
      <Link href="/forgot" className="text-center text-sm text-slate-500 hover:text-slate-950">Mot de passe oublié ?</Link>
    </form>
  )
}

export function SetupForm() {
  const router = useRouter()
  const { error, pending, onSubmit } = useSubmit(async (text) => {
    await unwrap(installDevSongue({ name: text('name'), email: text('email'), password: text('password'), currency: text('currency'), phone: text('phone'), companyEmail: '', address: text('address') }))
    router.replace('/dashboard'); router.refresh()
  })
  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <div><h1 className="text-xl font-semibold text-slate-950">Installer DevSongue</h1><p className="mt-1 text-sm text-slate-500">Crée le compte propriétaire. Cette page se ferme ensuite.</p></div>
      <Field label="Ton nom"><input name="name" autoComplete="name" required autoFocus className={inputClass} /></Field>
      <Field label="E-mail"><input name="email" type="email" autoComplete="username" required className={inputClass} /></Field>
      <Field label="Mot de passe" hint="10 caractères minimum."><input name="password" type="password" autoComplete="new-password" minLength={10} required className={inputClass} /></Field>
      <Field label="Devise"><select name="currency" defaultValue="XOF" className={inputClass}>{currencies.map((currency) => <option key={currency.code} value={currency.code}>{currency.label}</option>)}</select></Field>
      <Field label="Téléphone de l’entreprise"><input name="phone" type="tel" className={inputClass} /></Field>
      <Field label="Adresse"><input name="address" className={inputClass} /></Field>
      <ErrorText>{error}</ErrorText>
      <button type="submit" disabled={pending} className={buttonClass.primary}>{pending ? 'Installation…' : 'Installer'}</button>
    </form>
  )
}

function Done({ title, text }: { title: string; text: string }) {
  return (
    <div className="text-center" role="status">
      <h1 className="text-xl font-semibold text-slate-950">{title}</h1>
      <p className="mt-2 text-sm text-slate-500">{text}</p>
      <Link href="/login" className={`${buttonClass.primary} mt-4`}>Aller à la connexion</Link>
    </div>
  )
}

export function ForgotForm({ mailConfigured }: { mailConfigured: boolean }) {
  const [sent, setSent] = React.useState(false)
  const { error, pending, onSubmit } = useSubmit(async (text) => { await unwrap(requestPasswordReset({ email: text('email') })); setSent(true) })
  if (!mailConfigured) return <Done title="Mot de passe oublié" text="Demande à l’administrateur de DevSongue de te créer un lien depuis Paramètres, Membres." />
  if (sent) return <Done title="Vérifie ta boîte mail" text="Si un compte existe pour cette adresse, un lien vient d’être envoyé." />
  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <div><h1 className="text-xl font-semibold text-slate-950">Mot de passe oublié</h1><p className="mt-1 text-sm text-slate-500">Tu recevras un lien pour en choisir un nouveau.</p></div>
      <Field label="E-mail"><input name="email" type="email" autoComplete="username" required autoFocus className={inputClass} /></Field>
      <ErrorText>{error}</ErrorText>
      <button type="submit" disabled={pending} className={buttonClass.primary}>{pending ? 'Envoi…' : 'Envoyer le lien'}</button>
      <Link href="/login" className="text-center text-sm text-slate-500 hover:text-slate-950">Retour à la connexion</Link>
    </form>
  )
}

export function ResetForm({ token }: { token: string }) {
  const [done, setDone] = React.useState(false)
  const { error, pending, onSubmit } = useSubmit(async (text) => {
    if (text('password') !== text('confirm')) throw new Error('Les deux mots de passe sont différents.')
    await unwrap(resetPassword({ token, password: text('password') })); setDone(true)
  })
  if (done) return <Done title="Mot de passe modifié" text="Connecte-toi avec ton nouveau mot de passe." />
  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <h1 className="text-xl font-semibold text-slate-950">Nouveau mot de passe</h1>
      <Field label="Mot de passe" hint="10 caractères minimum."><input name="password" type="password" autoComplete="new-password" minLength={10} required autoFocus className={inputClass} /></Field>
      <Field label="Confirmation"><input name="confirm" type="password" autoComplete="new-password" minLength={10} required className={inputClass} /></Field>
      <ErrorText>{error}</ErrorText>
      <button type="submit" disabled={pending} className={buttonClass.primary}>Enregistrer</button>
    </form>
  )
}

export function InviteForm({ token, invitation }: { token: string; invitation: { email: string; roleName: string; inviterName: string; hasAccount: boolean; signedIn: boolean } }) {
  const [done, setDone] = React.useState(false)
  const { error, pending, onSubmit } = useSubmit(async (text) => {
    await unwrap(acceptInvitation({ token, name: text('name') || undefined, password: text('password') || undefined })); setDone(true)
  })
  if (done) return <Done title="Bienvenue chez DevSongue" text="Ton accès est prêt. Connecte-toi avec ton e-mail et ton mot de passe." />
  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <div><h1 className="text-xl font-semibold text-slate-950">Rejoindre DevSongue</h1><p className="mt-1 text-sm text-slate-500">{invitation.inviterName} t’invite avec le rôle « {invitation.roleName} ».</p></div>
      <Field label="E-mail"><input value={invitation.email} readOnly autoComplete="username" className={inputClass} /></Field>
      {!invitation.hasAccount ? <Field label="Ton nom"><input name="name" autoComplete="name" required autoFocus className={inputClass} /></Field> : null}
      {!invitation.signedIn ? <Field label="Mot de passe" hint={invitation.hasAccount ? 'Celui de ton compte existant.' : '10 caractères minimum.'}><input name="password" type="password" autoComplete={invitation.hasAccount ? 'current-password' : 'new-password'} minLength={invitation.hasAccount ? undefined : 10} required className={inputClass} /></Field> : null}
      <ErrorText>{error}</ErrorText>
      <button type="submit" disabled={pending} className={buttonClass.primary}>Accepter l’invitation</button>
    </form>
  )
}

export function InvalidLink({ text }: { text: string }) {
  return <Done title="Lien invalide" text={text} />
}
