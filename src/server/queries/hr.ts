import 'server-only'
import { dayKey } from '~/utils/period'
import { requireAccess } from '../access'
import { prisma } from '../db'

export async function getEmployees() {
  const { company, can } = await requireAccess('employee.read')
  const employees = await prisma.employee.findMany({ where: { companyId: company.id }, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }] })
  return { employees, canManage: can('employee.update') }
}

const employeeName = { select: { id: true, firstName: true, lastName: true, department: true, position: true } } as const

export async function getHrOverview() {
  const { company } = await requireAccess('employee.read', 'attendance')
  const now = new Date()
  const today = new Date(dayKey(now))
  const period = dayKey(now).slice(0, 7)
  const [employees, pendingLeaves, onLeave, attendance, payroll] = await Promise.all([
    prisma.employee.findMany({ where: { companyId: company.id, status: { not: 'Terminated' } }, select: { id: true, department: true, salary: true, status: true } }),
    prisma.leaveRequest.findMany({ where: { companyId: company.id, status: 'Pending' }, include: { employee: employeeName }, orderBy: { startDate: 'asc' }, take: 6 }),
    prisma.leaveRequest.findMany({ where: { companyId: company.id, status: 'Approved', startDate: { lte: today }, endDate: { gte: today } }, include: { employee: employeeName } }),
    prisma.attendance.groupBy({ by: ['status'], where: { companyId: company.id, date: today }, _count: { _all: true } }),
    prisma.payrollPayment.aggregate({ where: { companyId: company.id, period }, _sum: { netAmount: true }, _count: { _all: true } }),
  ])
  const departments = new Map<string, number>()
  for (const employee of employees) departments.set(employee.department, (departments.get(employee.department) ?? 0) + 1)
  return {
    headcount: employees.length,
    monthlySalaries: employees.reduce((sum, employee) => sum + employee.salary, 0),
    departments: [...departments].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    pendingLeaves,
    onLeave,
    attendance: Object.fromEntries(attendance.map((row) => [row.status, row._count._all])) as Record<string, number>,
    payroll: { paid: payroll._sum.netAmount ?? 0, count: payroll._count._all, period },
  }
}

export async function getLeaves() {
  const { company, can } = await requireAccess('employee.read', 'attendance')
  const [leaves, employees] = await Promise.all([
    prisma.leaveRequest.findMany({ where: { companyId: company.id }, include: { employee: employeeName }, orderBy: { startDate: 'desc' }, take: 500 }),
    prisma.employee.findMany({ where: { companyId: company.id, status: { not: 'Terminated' } }, select: { id: true, firstName: true, lastName: true }, orderBy: { lastName: 'asc' } }),
  ])
  return { leaves, employees, canManage: can('employee.update') }
}

export async function getAttendance(day: string) {
  const { company, can } = await requireAccess('employee.read', 'attendance')
  const date = new Date(day)
  const [employees, entries, leaves] = await Promise.all([
    prisma.employee.findMany({ where: { companyId: company.id, status: { not: 'Terminated' } }, ...employeeName, orderBy: { lastName: 'asc' } }),
    prisma.attendance.findMany({ where: { companyId: company.id, date } }),
    prisma.leaveRequest.findMany({ where: { companyId: company.id, status: 'Approved', startDate: { lte: date }, endDate: { gte: date } }, select: { employeeId: true } }),
  ])
  const saved = new Map(entries.map((entry) => [entry.employeeId, entry]))
  const away = new Set(leaves.map((leave) => leave.employeeId))
  return {
    day,
    recorded: entries.length > 0,
    canManage: can('employee.update'),
    rows: employees.map((employee) => ({
      ...employee,
      status: saved.get(employee.id)?.status ?? (away.has(employee.id) ? 'Leave' : 'Present'),
      note: saved.get(employee.id)?.note ?? '',
    })),
  }
}

export async function getPayroll(period: string) {
  const { company, can } = await requireAccess('employee.read')
  const canPay = can('employee.update') && can('finance.manage')
  const [employees, payments, accounts] = await Promise.all([
    prisma.employee.findMany({ where: { companyId: company.id, OR: [{ status: { not: 'Terminated' } }, { payrollPayments: { some: { period } } }] }, orderBy: { lastName: 'asc' } }),
    prisma.payrollPayment.findMany({ where: { companyId: company.id, period }, include: { transaction: { select: { account: { select: { name: true } } } } } }),
    canPay ? prisma.bankAccount.findMany({ where: { companyId: company.id, status: 'Active' }, select: { id: true, name: true, balance: true }, orderBy: { name: 'asc' } }) : [],
  ])
  const paid = new Map(payments.map((payment) => [payment.employeeId, payment]))
  return { period, canPay, accounts, rows: employees.map((employee) => ({ id: employee.id, name: `${employee.firstName} ${employee.lastName}`, position: employee.position, salary: employee.salary, payment: paid.get(employee.id) ?? null })) }
}
