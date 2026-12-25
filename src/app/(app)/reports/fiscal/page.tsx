import { page } from '~/server/page'
import { getFiscalReport } from '~/server/queries/fiscal'
import { readPeriod } from '~/utils/period'
import { FiscalReportView } from '~/views/FiscalReport'

export const metadata = { title: 'Rapport fiscal Côte d’Ivoire' }

export default page(async ({ search }) => <FiscalReportView data={await getFiscalReport(readPeriod(search))} />)
