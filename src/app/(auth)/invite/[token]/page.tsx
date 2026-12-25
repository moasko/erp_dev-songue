import { InvalidLink, InviteForm } from '~/components/AuthForms'
import { getInvitationInfo } from '~/server/queries/settings'

export const metadata = { title: 'Invitation' }

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const invitation = await getInvitationInfo(token)
  return invitation ? <InviteForm token={token} invitation={invitation} /> : <InvalidLink text="Cette invitation est expirée ou a déjà servi. Demande-en une nouvelle à l’administrateur." />
}
