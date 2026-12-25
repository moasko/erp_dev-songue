import { page } from '~/server/page'
import { getEmployees } from '~/server/queries/hr'
import { EmployeesView } from '~/views/Employees'

export const metadata = { title: 'Employés' }

export default page(async () => <EmployeesView data={await getEmployees()} />)
