import { page } from '~/server/page'
import { getInventoryData } from '~/server/queries/stock'
import { StockMovementsView } from '~/views/Inventory'

export const metadata = { title: 'Mouvements de stock' }

export default page(async () => <StockMovementsView data={await getInventoryData()} />)
