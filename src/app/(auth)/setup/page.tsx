import { redirect } from 'next/navigation'
import { SetupForm } from '~/components/AuthForms'
import { isInstalled } from '~/server/company'

export const metadata = { title: 'Installation' }

export const dynamic = 'force-dynamic'

export default async function SetupPage() {
  if (await isInstalled()) redirect('/login')
  return <SetupForm />
}
