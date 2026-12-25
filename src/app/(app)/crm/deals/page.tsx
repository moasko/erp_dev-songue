import { page } from '~/server/page'
import { getCrmData } from '~/server/queries/crm'
import { DealsView } from '~/views/Deals'

export const metadata = { title: 'Opportunités' }

export default page(async () => <DealsView data={await getCrmData()} />)
