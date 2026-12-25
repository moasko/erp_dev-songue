import { page } from '~/server/page'
import { getQuoteData } from '~/server/queries/sales'
import { QuotesView } from '~/views/Quotes'

export const metadata = { title: 'Devis' }

export default page(async () => <QuotesView data={await getQuoteData()} />)
