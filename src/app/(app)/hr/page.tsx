import { page } from '~/server/page'
import { getHrOverview } from '~/server/queries/hr'
import { HrOverviewView } from '~/views/Hr'

export const metadata = { title: 'Équipe' }

export default page(async () => <HrOverviewView data={await getHrOverview()} />)
