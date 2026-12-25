import { page } from '~/server/page'
import { getFinanceData } from '~/server/queries/finance'
import { readPeriod } from '~/utils/period'
import { BankAccountsView } from '~/views/BankAccounts'

export const metadata = { title: 'Comptes' }

export default page(async ({ search }) => <BankAccountsView data={await getFinanceData(readPeriod(search))} />)
