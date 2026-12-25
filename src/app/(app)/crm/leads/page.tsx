import { page } from '~/server/page'
import { getCrmData } from '~/server/queries/crm'
import { LeadsView } from '~/views/Leads'

export const metadata = { title: 'Prospects' }

export default page(async () => <LeadsView data={await getCrmData()} />)
