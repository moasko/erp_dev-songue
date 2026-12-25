import { redirect } from 'next/navigation'
import { getSessionContext } from '~/server/access'
import { isInstalled } from '~/server/company'

export default async function Home() {
  if (!(await isInstalled())) redirect('/setup')
  redirect((await getSessionContext())?.company ? '/dashboard' : '/login')
}

// Dépend de la session et de la base : jamais figé au build.
export const dynamic = 'force-dynamic'
