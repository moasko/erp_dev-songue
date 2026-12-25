import { page } from '~/server/page'
import { getDashboardData } from '~/server/queries/dashboard'
import { DashboardView } from '~/views/Dashboard'

export const metadata = { title: 'Accueil' }

export default page(async () => <DashboardView data={await getDashboardData()} />)
