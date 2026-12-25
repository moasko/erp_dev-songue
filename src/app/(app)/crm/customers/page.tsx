import { page } from '~/server/page'
import { getCustomersData } from '~/server/queries/crm'
import { CustomersView } from '~/views/Customers'

export const metadata = { title: 'Clients' }

export default page(async () => <CustomersView data={await getCustomersData()} />)
