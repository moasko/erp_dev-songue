import { page } from '~/server/page'
import { getSalesInvoicesData } from '~/server/queries/sales'
import { InvoicesView } from '~/views/Invoices'

export const metadata = { title: 'Factures' }

export default page(async () => <InvoicesView data={await getSalesInvoicesData()} />)
