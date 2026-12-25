import { page } from '~/server/page'
import { getFinanceData } from '~/server/queries/finance'
import { readPeriod } from '~/utils/period'
import { FinanceOverviewView } from '~/views/FinanceOverview'

export const metadata = { title: 'Trésorerie' }

export default page(async ({ search }) => <FinanceOverviewView data={await getFinanceData(readPeriod(search))} />)
