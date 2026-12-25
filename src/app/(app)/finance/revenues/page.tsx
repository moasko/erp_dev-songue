import { FinanceFlowPage } from '~/components/finance'
import { page } from '~/server/page'
import { getFinanceData } from '~/server/queries/finance'
import { readPeriod } from '~/utils/period'

export const metadata = { title: 'Recettes' }

export default page(async ({ search }) => <FinanceFlowPage kind="Income" data={await getFinanceData(readPeriod(search))} />)
