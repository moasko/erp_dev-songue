'use server'

import { z } from 'zod'
import { requireAccess } from '../access'
import { action } from '../action'
import { prisma } from '../db'
import { UserError } from '../errors'
import { audit, findActiveAccount } from '../helpers'
import { amount, id, longText, maxAmount, optionalEmail, parseDate, requiredText, shortText } from '../inputs'

const employeeInput = z.object({
  firstName: requiredText,
  lastName: requiredText,
  email: optionalEmail,
  phone: shortText.optional(),
  department: requiredText,
  position: requiredText,
  status: z.enum(['Active', 'OnLeave', 'Onboarding', 'Terminated']),
  type: z.enum(['Full-time', 'Part-time', 'Contract']),
  hireDate: requiredText,
  salary: amount,
})

function employeeData(data: z.output<typeof employeeInput>) {
  return { ...data, email: data.email || null, phone: data.phone || null, hireDate: parseDate(data.hireDate), salary: Math.round(data.salary) }
}

export const createEmployee = action(employeeInput, async (data) => {
    const access = await requireAccess('employee.create')
    const { company } = access
    const employee = await prisma.employee.create({ data: { companyId: company.id, ...employeeData(data) } })
    await audit(prisma, access, 'employee.created', 'Employee', employee.id, { name: `${employee.firstName} ${employee.lastName}` })
    return employee
  })

export const updateEmployee = action(employeeInput.extend({ employeeId: id }), async ({ employeeId, ...input }) => {
    const access = await requireAccess('employee.update')
    const { company } = access
    const employee = await prisma.employee.update({ where: { id: employeeId, companyId: company.id }, data: employeeData(input) })
    await audit(prisma, access, 'employee.updated', 'Employee', employee.id, { name: `${employee.firstName} ${employee.lastName}`, status: employee.status })
    return employee
  })

export const deleteEmployee = action(z.object({ employeeId: id }), async (data) => {
    const access = await requireAccess('employee.delete')
    const { company } = access
    const employee = await prisma.employee.findFirst({ where: { id: data.employeeId, companyId: company.id } })
    if (!employee) throw new UserError('Employé introuvable.')
    if (await prisma.payrollPayment.count({ where: { employeeId: employee.id } })) throw new UserError('Cet employé a déjà été payé : passe son statut à « Parti » pour garder l’historique.')
    await prisma.$transaction(async (tx) => {
      await audit(tx, access, 'employee.deleted', 'Employee', employee.id, { name: `${employee.firstName} ${employee.lastName}` })
      await tx.employee.delete({ where: { id: employee.id } })
    })
    return { ok: true }
  })

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'Une date saisie est invalide.' })

async function findEmployee(companyId: string, employeeId: string) {
  const employee = await prisma.employee.findFirst({ where: { id: employeeId, companyId } })
  if (!employee) throw new UserError('Employé introuvable.')
  return employee
}

export const createLeaveRequest = action(z.object({
  employeeId: id,
  type: z.enum(['Annual', 'Sick', 'Maternity', 'Unpaid', 'Other']),
  startDate: day,
  endDate: day,
  reason: longText.optional(),
}), async (data) => {
  const access = await requireAccess('employee.update', 'attendance')
  const employee = await findEmployee(access.company.id, data.employeeId)
  const startDate = parseDate(data.startDate)
  const endDate = parseDate(data.endDate)
  if (endDate < startDate) throw new UserError('La date de fin est avant la date de début.')
  const overlap = await prisma.leaveRequest.count({
    where: { employeeId: employee.id, status: { not: 'Rejected' }, startDate: { lte: endDate }, endDate: { gte: startDate } },
  })
  if (overlap) throw new UserError('Cet employé a déjà un congé sur cette période.')
  return prisma.$transaction(async (tx) => {
    const leave = await tx.leaveRequest.create({
      data: {
        companyId: access.company.id, employeeId: employee.id, type: data.type, startDate, endDate,
        days: Math.round((endDate.getTime() - startDate.getTime()) / 86_400_000) + 1, reason: data.reason || null,
      },
    })
    await audit(tx, access, 'leave.created', 'LeaveRequest', leave.id, { name: `${employee.firstName} ${employee.lastName}`, days: leave.days })
    return leave
  })
})

export const decideLeaveRequest = action(z.object({ leaveId: id, status: z.enum(['Approved', 'Rejected', 'Pending']) }), async (data) => {
  const access = await requireAccess('employee.update', 'attendance')
  const leave = await prisma.leaveRequest.findFirst({ where: { id: data.leaveId, companyId: access.company.id } })
  if (!leave) throw new UserError('Demande introuvable.')
  if (data.status !== 'Rejected' && leave.status === 'Rejected') {
    const overlap = await prisma.leaveRequest.count({ where: { id: { not: leave.id }, employeeId: leave.employeeId, status: { not: 'Rejected' }, startDate: { lte: leave.endDate }, endDate: { gte: leave.startDate } } })
    if (overlap) throw new UserError('Un autre congé existe déjà sur cette période.')
  }
  return prisma.$transaction(async (tx) => {
    const updated = await tx.leaveRequest.update({ where: { id: leave.id }, data: { status: data.status, decidedAt: data.status === 'Pending' ? null : new Date() } })
    await audit(tx, access, 'leave.decided', 'LeaveRequest', leave.id, { status: data.status })
    return updated
  })
})

export const deleteLeaveRequest = action(z.object({ leaveId: id }), async (data) => {
  const access = await requireAccess('employee.update', 'attendance')
  const leave = await prisma.leaveRequest.findFirst({ where: { id: data.leaveId, companyId: access.company.id } })
  if (!leave) throw new UserError('Demande introuvable.')
  await prisma.$transaction(async (tx) => {
    await audit(tx, access, 'leave.deleted', 'LeaveRequest', leave.id)
    await tx.leaveRequest.delete({ where: { id: leave.id } })
  })
  return { ok: true }
})

export const saveAttendance = action(z.object({
  date: day,
  entries: z.array(z.object({ employeeId: id, status: z.enum(['Present', 'Late', 'Absent', 'Leave']), note: shortText.optional() })).min(1).max(1000),
}), async (data) => {
  const access = await requireAccess('employee.update', 'attendance')
  const date = parseDate(data.date)
  const ids = [...new Set(data.entries.map((entry) => entry.employeeId))]
  if ((await prisma.employee.count({ where: { companyId: access.company.id, id: { in: ids } } })) !== ids.length) throw new UserError('Employé introuvable.')
  await prisma.$transaction(async (tx) => {
    for (const entry of data.entries) {
      const values = { status: entry.status, note: entry.note || null }
      await tx.attendance.upsert({
        where: { employeeId_date: { employeeId: entry.employeeId, date } },
        update: values,
        create: { companyId: access.company.id, employeeId: entry.employeeId, date, ...values },
      })
    }
    await audit(tx, access, 'attendance.saved', 'Attendance', data.date, { date: data.date, count: data.entries.length })
  }, { timeout: 30_000 })
  return { ok: true }
})

export const payEmployee = action(z.object({
  employeeId: id,
  accountId: id,
  period: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, { error: 'Le mois de paie est invalide.' }),
  baseSalary: amount,
  bonus: amount.default(0),
  deduction: amount.default(0),
  note: shortText.optional(),
}), async (data) => {
  // La paie touche au personnel et à la trésorerie : les deux droits sont exigés.
  await requireAccess('employee.update')
  const access = await requireAccess('finance.manage')
  const { company } = access
  const employee = await findEmployee(company.id, data.employeeId)
  const account = await findActiveAccount(company.id, data.accountId)
  const [baseSalary, bonus, deduction] = [data.baseSalary, data.bonus, data.deduction].map(Math.round)
  const netAmount = baseSalary + bonus - deduction
  if (netAmount <= 0) throw new UserError('Le net à payer doit être supérieur à zéro.')
  if (netAmount > maxAmount) throw new UserError('Le net à payer est trop élevé.')
  if (await prisma.payrollPayment.count({ where: { employeeId: employee.id, period: data.period } })) throw new UserError('Ce salaire est déjà payé pour ce mois.')
  const name = `${employee.firstName} ${employee.lastName}`
  return prisma.$transaction(async (tx) => {
    const debited = await tx.bankAccount.updateMany({ where: { id: account.id, balance: { gte: netAmount } }, data: { balance: { decrement: netAmount } } })
    if (!debited.count) throw new UserError(`Solde insuffisant sur ${account.name}.`)
    const transaction = await tx.transaction.create({ data: { companyId: company.id, accountId: account.id, description: `Salaire ${name} - ${data.period}`, amount: netAmount, type: 'Expense', category: 'Salaires', reference: `PAIE-${data.period}` } })
    const payment = await tx.payrollPayment.create({ data: { companyId: company.id, employeeId: employee.id, period: data.period, baseSalary, bonus, deduction, netAmount, transactionId: transaction.id, note: data.note || null } })
    await audit(tx, access, 'payroll.paid', 'PayrollPayment', payment.id, { name, period: data.period, netAmount })
    return payment
  })
})

export const cancelPayroll = action(z.object({ paymentId: id }), async (data) => {
  await requireAccess('employee.update')
  const access = await requireAccess('finance.manage')
  const payment = await prisma.payrollPayment.findFirst({ where: { id: data.paymentId, companyId: access.company.id }, include: { transaction: true } })
  if (!payment) throw new UserError('Paiement introuvable.')
  await prisma.$transaction(async (tx) => {
    await tx.payrollPayment.delete({ where: { id: payment.id } })
    if (payment.transaction) {
      await tx.bankAccount.update({ where: { id: payment.transaction.accountId }, data: { balance: { increment: payment.transaction.amount } } })
      await tx.transaction.delete({ where: { id: payment.transaction.id } })
    }
    await audit(tx, access, 'payroll.cancelled', 'PayrollPayment', payment.id, { period: payment.period, netAmount: payment.netAmount })
  })
  return { ok: true }
})
