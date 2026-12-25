import { page } from '~/server/page'
import { getVendorData } from '~/server/queries/purchases'
import { VendorsView } from '~/views/Vendors'

export const metadata = { title: 'Fournisseurs' }

export default page(async () => <VendorsView data={await getVendorData()} />)
