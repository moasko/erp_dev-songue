import { page } from '~/server/page'
import { getAttendance } from '~/server/queries/hr'
import { readPeriod } from '~/utils/period'
import { AttendanceView } from '~/views/Hr'

export const metadata = { title: 'Présences' }

export default page(async ({ search }) => {
  const { to: day } = readPeriod({ from: search.day, to: search.day })
  return <AttendanceView key={day} data={await getAttendance(day)} />
})
