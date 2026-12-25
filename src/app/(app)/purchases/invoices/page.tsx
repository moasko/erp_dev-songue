import { page } from '~/server/page'
import { getPurchasesData } from '~/server/queries/purchases'
import { PurchaseInvoicesView } from '~/views/PurchaseInvoices'

export const metadata = { title: 'Factures d’achat' }

export default page(async () => <PurchaseInvoicesView data={await getPurchasesData()} />)
