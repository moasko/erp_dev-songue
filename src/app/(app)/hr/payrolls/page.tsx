import { page } from '~/server/page'
import { getPayroll } from '~/server/queries/hr'
import { dayKey } from '~/utils/period'
import { PayrollView } from '~/views/Hr'

export const metadata = { title: 'Paie' }

export default page(async ({ search }) => {
  const period = typeof search.period === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(search.period) ? search.period : dayKey(new Date()).slice(0, 7)
  return <PayrollView data={await getPayroll(period)} />
})
