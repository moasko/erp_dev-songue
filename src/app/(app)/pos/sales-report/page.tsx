import { requireAccess } from '~/server/access'
import { loadPosReport } from '~/server/actions/pos'
import { page } from '~/server/page'
import { readPeriod } from '~/utils/period'
import { PosReportView } from '~/views/PosReport'

export const metadata = { title: 'Rapport de caisse' }

export default page(async ({ search }) => {
  await requireAccess('pos.read')
  const period = readPeriod(search)
  const result = await loadPosReport({ start: period.start.toISOString(), end: period.end.toISOString() })
  if (!result.success) throw new Error(result.error)
  return <PosReportView report={result.data} period={{ from: period.from, to: period.to }} />
})
