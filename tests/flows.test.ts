import { beforeAll, describe, expect, it } from 'vitest'
import { acceptInvitation, installDevSongue, login, logout, resetPassword } from '~/server/actions/auth'
import { createInvitation, createPasswordResetLink, updateCompanyProfile, updateMembership, updateModule } from '~/server/actions/admin'
import { adjustStock, createCatalogItem } from '~/server/actions/catalog'
import { cancelPayroll, createEmployee, createLeaveRequest, decideLeaveRequest, payEmployee, saveAttendance } from '~/server/actions/hr'
import { cancelSalesInvoice, cancelSalesInvoicePayment, createInvoiceFromQuote, createSalesInvoice, issueSalesInvoice, recordSalesInvoicePayment } from '~/server/actions/invoices'
import { adjustBankAccount, createBankAccount, createFinanceTransaction, deleteFinanceTransaction } from '~/server/actions/finance'
import { closePosSession, createPosSale, openPosSession, refundPosTicket } from '~/server/actions/pos'
import { cancelPurchaseInvoice, createPurchaseInvoice, recordPurchaseInvoicePayment } from '~/server/actions/purchases'
import { createQuote, updateQuoteStatus } from '~/server/actions/quotes'
import { prisma } from '~/server/db'
import { requireAccess } from '~/server/access'
import { exportCompany } from '~/server/export'
import { getDashboardData } from '~/server/queries/dashboard'
import { getFinanceData } from '~/server/queries/finance'
import { getFiscalReport } from '~/server/queries/fiscal'
import { getReportsData } from '~/server/queries/reports'
import { getLeaves, getPayroll } from '~/server/queries/hr'
import { getAdministration, getAuditLog } from '~/server/queries/settings'
import { dayKey, readPeriod } from '~/utils/period'

const owner = { email: 'gerant@devsongue.test', password: 'mot-de-passe-test' }
const cashier = { email: 'caisse@devsongue.test', password: 'mot-de-passe-caisse' }
const jar = (globalThis as any).cookieJar as Map<string, string>

type Result<T> = { success: true; data: T } | { success: false; error: string }
async function ok<T>(promise: Promise<Result<T>>): Promise<T> {
  const result = await promise
  if (!result.success) throw new Error(result.error)
  return result.data
}
async function refused(promise: Promise<Result<unknown>>) {
  const result = await promise
  expect(result.success).toBe(false)
  return result.success ? '' : result.error
}
const stockOf = async (id: string) => (await prisma.catalogItem.findUniqueOrThrow({ where: { id } })).stock
// Le solde affiché doit toujours être la somme des opérations du compte.
async function balancesMatchLedger() {
  for (const account of await prisma.bankAccount.findMany({ include: { transactions: true } })) {
    const sum = account.transactions.reduce((total, row) => total + (row.type === 'Income' || row.type === 'Opening' || row.type === 'TransferIn' ? row.amount : -row.amount), 0)
    expect(account.balance, account.name).toBe(sum)
  }
}

let productId = ''
let accountId = ''

beforeAll(async () => {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((row) => `"${row.tablename}"`).join(',')} CASCADE`)
  await ok(installDevSongue({ name: 'Gérant', currency: 'XOF', ...owner }))
  const item = await ok(createCatalogItem({ name: 'Clavier', sku: 'CLAV', type: 'Product', price: 10000, cost: 6000, stock: 5, minStockLevel: 1 } as Parameters<typeof createCatalogItem>[0]))
  productId = (item as { id: string }).id
  accountId = (await prisma.bankAccount.findFirstOrThrow()).id
}, 60_000)

describe('installation', () => {
  it('ne se fait qu’une fois', async () => {
    expect(await refused(installDevSongue({ name: 'Autre', currency: 'XOF', email: 'x@y.test', password: 'mot-de-passe-test' }))).toMatch(/déjà installée/)
    expect(await prisma.company.count()).toBe(1)
  })
})

describe('caisse', () => {
  it('vend, refuse le stock insuffisant, rembourse et clôture juste', async () => {
    expect(await refused(createPosSale({ paymentMethod: 'cash', lines: [{ itemId: productId, quantity: 1 }] }))).toMatch(/Ouvre/)
    await ok(openPosSession({ openingBalance: 20000 }))
    const sale = await ok(createPosSale({ paymentMethod: 'cash', discount: 1000, cashReceived: 20000, lines: [{ itemId: productId, quantity: 2 }] }))
    expect(sale).toMatchObject({ total: 19000, change: 1000 })
    expect(await stockOf(productId)).toBe(3)
    expect(await refused(createPosSale({ paymentMethod: 'cash', lines: [{ itemId: productId, quantity: 4 }] }))).toMatch(/Stock insuffisant/)
    await ok(createPosSale({ paymentMethod: 'cash', lines: [{ itemId: productId, quantity: 1 }] }))

    const ticket = await prisma.posTicket.findFirstOrThrow({ where: { reference: sale.reference } })
    await ok(refundPosTicket({ ticketId: ticket.id, reason: 'Défaut' }))
    await refused(refundPosTicket({ ticketId: ticket.id, reason: 'Encore' }))
    expect(await stockOf(productId)).toBe(4)
    const closed = await ok(closePosSession({ closingBalance: 29500 }))
    expect(closed).toMatchObject({ expectedBalance: 30000, difference: -500 })
    await balancesMatchLedger()
  })

  it('ne vend pas deux fois le dernier article', async () => {
    await ok(openPosSession({ openingBalance: 0 }))
    await ok(adjustStock({ itemId: productId, countedStock: 1, reason: 'Inventaire' }))
    const line = { paymentMethod: 'mobile' as const, lines: [{ itemId: productId, quantity: 1 }] }
    const results = await Promise.all([createPosSale(line), createPosSale(line), createPosSale(line)])
    expect(results.filter((result) => result.success)).toHaveLength(1)
    expect(await stockOf(productId)).toBe(0)
    await ok(closePosSession({ closingBalance: 0 }))
    await balancesMatchLedger()
  })
})

describe('devis et factures', () => {
  it('va du devis au paiement complet sans double encaissement', async () => {
    const quote = await ok(createQuote({ title: 'Site web', customerName: 'Awa', validUntil: '2027-01-31', discountRate: 10, taxRate: 18, lines: [{ description: 'Site', quantity: 1, unitPrice: 100000 }] })) as { id: string }
    await ok(updateQuoteStatus({ quoteId: quote.id, status: 'Accepted' } as Parameters<typeof updateQuoteStatus>[0]))
    const attempts = await Promise.all([createInvoiceFromQuote({ quoteId: quote.id }), createInvoiceFromQuote({ quoteId: quote.id })])
    expect(attempts.filter((result) => result.success)).toHaveLength(1)
    const invoice = await prisma.salesInvoice.findFirstOrThrow({ where: { quoteId: quote.id } })
    expect(invoice.totalCents).toBe(106200)
    if (invoice.status === 'Draft') await ok(issueSalesInvoice({ invoiceId: invoice.id }))

    const pay = (amount: number) => recordSalesInvoicePayment({ invoiceId: invoice.id, accountId, amount, method: 'Cash' })
    await ok(pay(50000))
    expect(await refused(cancelSalesInvoice({ invoiceId: invoice.id }))).toMatch(/paiements/)
    expect(await refused(pay(60000))).toMatch(/dépasse/)
    const rest = await Promise.all([pay(56200), pay(56200)])
    expect(rest.filter((result) => result.success)).toHaveLength(1)
    expect(await prisma.salesInvoice.findUniqueOrThrow({ where: { id: invoice.id } })).toMatchObject({ status: 'Paid', paidCents: 106200 })
    await balancesMatchLedger()
  })
})

describe('achats et paie', () => {
  it('paie un fournisseur', async () => {
    const created = await ok(createPurchaseInvoice({ vendorName: 'Grossiste', category: 'Stock', amount: 30000, status: 'Pending' }))
    expect(created).toBeTruthy()
    const invoice = await prisma.purchaseInvoice.findFirstOrThrow()
    await ok(recordPurchaseInvoicePayment({ invoiceId: invoice.id, accountId, amount: 30000, method: 'Cash' } as Parameters<typeof recordPurchaseInvoicePayment>[0]))
    expect((await prisma.purchaseInvoice.findUniqueOrThrow({ where: { id: invoice.id } })).paidCents).toBe(30000)
    await balancesMatchLedger()
  })

  it('paie un salaire une seule fois par mois, et sait l’annuler', async () => {
    const employee = await ok(createEmployee({ firstName: 'Aya', lastName: 'Koné', department: 'Boutique', position: 'Vendeuse', status: 'Active', type: 'Full-time', hireDate: '2026-01-05', salary: 40000 } as Parameters<typeof createEmployee>[0])) as { id: string }
    const pay = () => payEmployee({ employeeId: employee.id, accountId, period: '2026-12', baseSalary: 40000, bonus: 5000, deduction: 2000 })
    const results = await Promise.all([pay(), pay()])
    expect(results.filter((result) => result.success)).toHaveLength(1)
    const row = (await getPayroll('2026-12')).rows[0]
    expect(row.payment?.netAmount).toBe(43000)
    await balancesMatchLedger()
    await ok(cancelPayroll({ paymentId: row.payment!.id }))
    expect((await getPayroll('2026-12')).rows[0].payment).toBeNull()
    await balancesMatchLedger()

    await refused(createLeaveRequest({ employeeId: employee.id, type: 'Annual', startDate: '2026-12-28', endDate: '2026-12-30' }))
    await ok(updateModule({ moduleKey: 'attendance', enabled: true }))
    await ok(createLeaveRequest({ employeeId: employee.id, type: 'Annual', startDate: '2026-12-28', endDate: '2026-12-30' }))
    const leave = (await getLeaves()).leaves[0]
    expect(leave.days).toBe(3)
    await ok(decideLeaveRequest({ leaveId: leave.id, status: 'Approved' }))
    await ok(saveAttendance({ date: '2026-12-24', entries: [{ employeeId: employee.id, status: 'Late', note: '' }] }))
  })
})

describe('rapports', () => {
  it('déduit les remboursements des recettes', async () => {
    const today = dayKey(new Date())
    const report = await getReportsData(readPeriod({ from: today, to: today }))
    // Tickets 19 000 + 10 000 + 10 000, facture 106 200, remboursement 19 000.
    expect(report.refunds).toBe(19000)
    expect(report.income).toBe(126200)
    expect(report.expenses).toBe(30000)
  })
})

describe('stock relié aux factures et aux achats', () => {
  it('reçoit un achat en stock et en retient le prix', async () => {
    const before = (await stockOf(productId))!
    await ok(createPurchaseInvoice({ vendorName: 'Grossiste', category: 'Achat stock', status: 'Pending', lines: [{ itemId: productId, quantity: 10, unitCost: 6500 }] } as Parameters<typeof createPurchaseInvoice>[0]))
    const purchase = await prisma.purchaseInvoice.findFirstOrThrow({ where: { lines: { some: {} } } })
    expect(purchase.totalCents).toBe(65000)
    expect(await prisma.catalogItem.findUniqueOrThrow({ where: { id: productId } })).toMatchObject({ stock: before + 10, cost: 6500 })

    const lines = [{ itemId: productId, description: 'Clavier', quantity: 4, unitPrice: 10000 }]
    const draft = await ok(createSalesInvoice({ lines, issue: false, discountRate: 0, taxRate: 0 } as Parameters<typeof createSalesInvoice>[0])) as { id: string }
    expect(await stockOf(productId)).toBe(before + 10)
    await ok(issueSalesInvoice({ invoiceId: draft.id }))
    expect(await stockOf(productId)).toBe(before + 6)
    // Les articles déjà vendus ne peuvent plus être rendus au fournisseur.
    expect(await refused(cancelPurchaseInvoice({ invoiceId: purchase.id }))).toBeTruthy()
    const tooMany = await ok(createSalesInvoice({ lines: [{ ...lines[0], quantity: 99 }], issue: false, discountRate: 0, taxRate: 0 } as Parameters<typeof createSalesInvoice>[0])) as { id: string }
    expect(await refused(issueSalesInvoice({ invoiceId: tooMany.id }))).toMatch(/[Ss]tock/)

    await ok(recordSalesInvoicePayment({ invoiceId: draft.id, accountId, amount: 40000, method: 'Cash' }))
    await balancesMatchLedger()
    const payment = await prisma.payment.findFirstOrThrow({ where: { salesInvoiceId: draft.id } })
    const cancels = await Promise.all([cancelSalesInvoicePayment({ paymentId: payment.id }), cancelSalesInvoicePayment({ paymentId: payment.id })])
    expect(cancels.filter((result) => result.success)).toHaveLength(1)
    await balancesMatchLedger()
    expect(await prisma.salesInvoice.findUniqueOrThrow({ where: { id: draft.id } })).toMatchObject({ status: 'Sent', paidCents: 0 })

    await ok(cancelSalesInvoice({ invoiceId: draft.id }))
    expect(await stockOf(productId)).toBe(before + 10)
    await ok(cancelPurchaseInvoice({ invoiceId: purchase.id }))
    expect(await stockOf(productId)).toBe(before)
  })

  it('un compte de caisse renommé reste celui de la caisse', async () => {
    const count = await prisma.bankAccount.count()
    await prisma.bankAccount.update({ where: { id: accountId }, data: { name: 'Tiroir boutique' } })
    await ok(adjustStock({ itemId: productId, countedStock: 1, reason: 'Inventaire' }))
    await ok(openPosSession({ openingBalance: 0 }))
    const sale = await ok(createPosSale({ paymentMethod: 'cash', lines: [{ itemId: productId, quantity: 1 }] }))
    const ticket = await prisma.posTicket.findFirstOrThrow({ where: { reference: sale.reference } })
    await ok(refundPosTicket({ ticketId: ticket.id, reason: 'Essai' }))
    await ok(closePosSession({ closingBalance: 0 }))
    expect(await prisma.bankAccount.count()).toBe(count)
    await balancesMatchLedger()
  })
})

describe('rapport fiscal ivoirien', () => {
  it('ne calcule la TVA que pour les régimes réels', async () => {
    const today = dayKey(new Date())
    const period = readPeriod({ from: today, to: today })
    const profile = { name: 'DevSongue', currency: 'XOF', locale: (await prisma.company.findFirstOrThrow()).locale, logoUrl: '', email: '', website: '' }
    await ok(updateCompanyProfile({ ...profile, taxRegime: 'RSI' } as Parameters<typeof updateCompanyProfile>[0]))
    await ok(createPurchaseInvoice({ vendorName: 'Grossiste', category: 'Services', amount: 11800, taxAmount: 1800, status: 'Pending' } as Parameters<typeof createPurchaseInvoice>[0]))
    const real = await getFiscalReport(period)
    // Facture 106 200 dont 16 200 de TVA, caisse 20 000 nets TVA comprise.
    expect(real.turnover).toBe(126200)
    expect(real.collected).toBe(16200 + Math.round(20000 - 20000 / 1.18))
    expect(real.balance).toBe(real.collected - 1800)
    expect(real.methods.reduce((sum, row) => sum + row.amount, 0)).toBe(126200)
    expect(real.result).toBe(96200)
    // Le reçu d'un régime réel garde la TVA comprise dans son total.
    await ok(openPosSession({ openingBalance: 0 }))
    const sale = await ok(createPosSale({ paymentMethod: 'cash', lines: [{ itemId: productId, quantity: 1 }] }))
    expect(sale.tax).toBe(1525)
    const ticket = await prisma.posTicket.findFirstOrThrow({ where: { reference: sale.reference } })
    expect(ticket.taxCents).toBe(1525)
    await ok(refundPosTicket({ ticketId: ticket.id, reason: 'Essai' }))
    await ok(closePosSession({ closingBalance: 0 }))
    await ok(updateCompanyProfile({ ...profile, taxRegime: 'TEE' } as Parameters<typeof updateCompanyProfile>[0]))
    expect(await getFiscalReport(period)).toMatchObject({ vat: false, turnover: 126200 })
  })
})

describe('accès', () => {
  it('invite un caissier limité à ses droits, puis suspend son accès', async () => {
    const admin = await getAdministration()
    const role = admin.roles.find((entry) => entry.systemKey === 'cashier')!
    const { invitePath } = await ok(createInvitation({ email: cashier.email, roleId: role.id }))
    const token = invitePath.split('/').pop()!
    const ownerCookies = new Map(jar)

    jar.clear()
    await ok(acceptInvitation({ token, name: 'Yao', password: cashier.password }))
    await refused(acceptInvitation({ token, name: 'Yao', password: cashier.password }))
    jar.clear()
    await ok(login(cashier))
    await expect(getAdministration()).rejects.toThrow()
    await expect(getPayroll('2026-12')).rejects.toThrow()
    await refused(updateModule({ moduleKey: 'pos', enabled: false }))
    await refused(createPurchaseInvoice({ vendorName: 'X', category: 'Y', amount: 1 }))
    await ok(openPosSession({ openingBalance: 0 }))
    const cashierCookies = new Map(jar)

    const as = (cookies: Map<string, string>) => { jar.clear(); for (const [key, value] of cookies) jar.set(key, value) }
    as(ownerCookies)
    const member = (await getAdministration()).users.find((entry) => entry.email === cashier.email)!
    const { resetPath } = await ok(createPasswordResetLink({ membershipId: member.id }))
    const resetToken = resetPath.split('/').pop()!
    await ok(resetPassword({ token: resetToken, password: 'nouveau-mot-de-passe' }))
    await refused(resetPassword({ token: resetToken, password: 'encore-un-autre-mdp' }))
    as(cashierCookies)
    await refused(closePosSession({ closingBalance: 0 }))
    jar.clear()
    await refused(login(cashier))
    await ok(login({ email: cashier.email, password: 'nouveau-mot-de-passe' }))
    const renewed = new Map(jar)
    as(ownerCookies)
    await ok(updateMembership({ membershipId: member.id, roleIds: member.roleIds, status: 'SUSPENDED' }))
    as(renewed)
    await refused(closePosSession({ closingBalance: 0 }))
    as(ownerCookies)
    expect((await getAuditLog({ page: 1, query: 'invitation' })).total).toBeGreaterThan(0)
  })

  it('bloque un compte après cinq mots de passe faux, même envoyés ensemble', async () => {
    const session = new Map(jar)
    const wrong = { email: 'cible@devsongue.test', password: 'pas-le-bon' }
    await Promise.all(Array.from({ length: 5 }, () => login(wrong)))
    expect(await refused(login(wrong))).toMatch(/Trop de tentatives/)
    expect((await prisma.loginAttempt.findUniqueOrThrow({ where: { key: 'login:email:cible@devsongue.test' } })).blockedUntil).not.toBeNull()
    await prisma.loginAttempt.deleteMany()
    jar.clear()
    for (const [key, value] of session) jar.set(key, value)
  })

  it('un module désactivé est fermé même au propriétaire', async () => {
    await ok(updateModule({ moduleKey: 'pos', enabled: false }))
    await refused(openPosSession({ openingBalance: 0 }))
    await ok(updateModule({ moduleKey: 'pos', enabled: true }))
    await ok(logout())
    await expect(getAdministration()).rejects.toThrow()
  })
})

describe('soldes', () => {
  it('signale un solde négatif et le corrige sans gonfler le résultat', async () => {
    await ok(login(owner))
    const account = await ok(createBankAccount({ name: 'Caisse test', type: 'Cash', openingBalance: 0 })) as { id: string }
    await ok(createFinanceTransaction({ accountId: account.id, description: 'Achat payé', amount: 3173646, type: 'Expense', category: 'Achat stock' }))
    expect((await getDashboardData()).todo[0]).toMatchObject({ kind: 'negative_account', amount: -3173646 })

    const month = readPeriod({})
    const before = (await getFinanceData(month)).totals
    const fix = { accountId: account.id, expectedBalance: -3173646, actualBalance: 50000 }
    expect(await refused(adjustBankAccount({ ...fix, category: 'Écart de caisse' }))).toMatch(/sens/)
    expect(await refused(adjustBankAccount({ ...fix, expectedBalance: 0, category: 'Apport' }))).toMatch(/vient de changer/)
    const entry = await ok(adjustBankAccount({ ...fix, category: 'Apport' })) as { id: string }
    const after = await getFinanceData(month)
    expect(after.accounts.find((row) => row.id === account.id)).toMatchObject({ balance: 50000, moneyIn: 3223646, moneyOut: 3173646 })
    expect(after.totals).toMatchObject({ income: before.income, expense: before.expense, capital: before.capital + 3223646 })
    expect((await getDashboardData()).todo.some((row) => row.kind === 'negative_account')).toBe(false)
    expect(await refused(adjustBankAccount({ ...fix, expectedBalance: 50000, category: 'Apport' }))).toMatch(/déjà juste/)

    await ok(adjustBankAccount({ ...fix, expectedBalance: 50000, actualBalance: 48000, category: 'Écart de caisse' }))
    await balancesMatchLedger()
    await ok(deleteFinanceTransaction({ transactionId: entry.id }))
    await balancesMatchLedger()
  })

  it('exporte les données du propriétaire, sans secret', async () => {
    const access = await requireAccess()
    const text = JSON.stringify(await exportCompany(access))
    expect(text).toContain('Caisse test')
    expect(text).not.toMatch(/passwordHash|tokenHash|totpSecret/)
    await expect(exportCompany({ ...access, user: { ...access.user, isOwner: false } })).rejects.toThrow()
  })
})
