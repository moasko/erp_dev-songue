import { redirect } from 'next/navigation'
import { LoginForm } from '~/components/AuthForms'
import { getSessionContext } from '~/server/access'
import { isInstalled } from '~/server/company'

export const metadata = { title: 'Connexion' }

export default async function LoginPage() {
  if (!(await isInstalled())) redirect('/setup')
  if ((await getSessionContext())?.company) redirect('/dashboard')
  return <LoginForm />
}

// Dépend de la session et de la base : jamais figé au build.
export const dynamic = 'force-dynamic'
