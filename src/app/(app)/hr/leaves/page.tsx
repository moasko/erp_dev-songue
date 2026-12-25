import { page } from '~/server/page'
import { getLeaves } from '~/server/queries/hr'
import { LeavesView } from '~/views/Hr'

export const metadata = { title: 'Congés' }

export default page(async () => <LeavesView data={await getLeaves()} />)
