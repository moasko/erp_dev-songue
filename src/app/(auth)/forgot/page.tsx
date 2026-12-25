import { ForgotForm } from '~/components/AuthForms'
import { mailIsConfigured } from '~/server/mail'

export const metadata = { title: 'Mot de passe oublié' }

// La configuration d'envoi se lit au démarrage du serveur, pas au build.
export const dynamic = 'force-dynamic'

export default function ForgotPage() {
  return <ForgotForm mailConfigured={mailIsConfigured()} />
}
