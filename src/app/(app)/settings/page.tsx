import { requireAccess } from '~/server/access'
import { page } from '~/server/page'
import { getAccount, getAdministration } from '~/server/queries/settings'
import { SettingsView } from '~/views/Settings'

export const metadata = { title: 'Paramètres' }

export default page(async ({ search }) => {
  const { can } = await requireAccess()
  const [account, admin] = await Promise.all([getAccount(), can('company.manage') ? getAdministration() : null])
  return <SettingsView account={account} admin={admin} initialTab={String(search.tab ?? '')} />
})
