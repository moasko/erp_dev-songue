import { page } from '~/server/page'
import { getReportsData } from '~/server/queries/reports'
import { readPeriod } from '~/utils/period'
import { ReportsView } from '~/views/Reports'

export const metadata = { title: 'Rapports' }

export default page(async ({ search }) => <ReportsView data={await getReportsData(readPeriod(search))} />)
