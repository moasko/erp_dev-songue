import { page } from '~/server/page'
import { getPosData } from '~/server/queries/pos'
import { RegisterView } from '~/views/Register'

export const metadata = { title: 'Caisse' }

export default page(async () => <RegisterView data={await getPosData()} />)
