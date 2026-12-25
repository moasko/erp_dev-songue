import { InvalidLink, ResetForm } from '~/components/AuthForms'
import { isResetTokenValid } from '~/server/queries/settings'

export const metadata = { title: 'Nouveau mot de passe' }

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return (await isResetTokenValid(token)) ? <ResetForm token={token} /> : <InvalidLink text="Ce lien est expiré ou a déjà servi. Demande-en un nouveau." />
}
