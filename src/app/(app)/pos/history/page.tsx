import { page } from '~/server/page'
import { getPosData } from '~/server/queries/pos'
import { TicketHistoryView } from '~/views/TicketHistory'

export const metadata = { title: 'Tickets' }

export default page(async () => <TicketHistoryView data={await getPosData()} />)
