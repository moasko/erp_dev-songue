import { page } from '~/server/page'
import { getInventoryData } from '~/server/queries/stock'
import { InventoryView } from '~/views/Inventory'

export const metadata = { title: 'Stock' }

export default page(async () => <InventoryView data={await getInventoryData()} />)
