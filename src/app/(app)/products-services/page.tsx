import { page } from '~/server/page'
import { getCatalogData } from '~/server/queries/stock'
import { ProductsView } from '~/views/Products'

export const metadata = { title: 'Produits et services' }

export default page(async () => <ProductsView data={await getCatalogData()} />)
