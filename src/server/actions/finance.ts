'use server'

import { z } from 'zod'
import { requireAccess } from '../access'
import { action } from '../action'
import { prisma } from '../db'
import { UserError } from '../errors'
import { audit, findActiveAccount, posAccount, signedAmount } from '../helpers'
import { amount, id, parseDate, positiveAmount, requiredText, shortText } from '../inputs'

export const createFinanceTransaction = action(z.object({
    accountId: shortText.optional(),
    description: requiredText,
    amount: positiveAmount,
    type: z.enum(['Income', 'Expense']),
    category: requiredText,
    reference: shortText.optional(),
    date: z.string().optional(),
  }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    const account = data.accountId
      ? await findActiveAccount(company.id, data.accountId)
      : await posAccount(company, 'cash')
    const accountId = account.id
    const amount = Math.round(data.amount)
    return prisma.$transaction(async (tx) => {
      const transaction = await tx.transaction.create({
        data: {
          companyId: company.id,
          accountId,
          date: data.date ? parseDate(data.date) : new Date(),
          description: data.description.trim(),
          amount,
          type: data.type,
          category: data.category.trim(),
          reference: data.reference?.trim() || null,
          status: 'Completed',
        },
      })
      await tx.bankAccount.update({
        where: { id: accountId, companyId: company.id },
        data: { balance: { increment: data.type === 'Income' ? amount : -amount } },
      })
      await audit(tx, access, 'transaction.created', 'Transaction', transaction.id, { type: data.type, amount })
      return transaction
    })
  })

const bankAccountInput = z.object({
  name: requiredText,
  type: z.enum(['Cash', 'MobileMoney', 'Checking', 'Savings', 'CreditCard']),
  accountNumber: shortText.optional(),
})

export const createBankAccount = action(bankAccountInput.extend({ openingBalance: amount.default(0) }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    const openingBalance = Math.round(data.openingBalance)
    return prisma.$transaction(async (tx) => {
      const account = await tx.bankAccount.create({
        data: { companyId: company.id, name: data.name, type: data.type, accountNumber: data.accountNumber || null, balance: openingBalance, currency: company.currency },
      })
      // Le solde d'ouverture est trace, mais avec un type a part : ce n'est ni
      // une recette ni une depense, il ne doit pas fausser les rapports.
      if (openingBalance > 0) {
        await tx.transaction.create({
          data: { companyId: company.id, accountId: account.id, description: `Solde d'ouverture - ${account.name}`, amount: openingBalance, type: 'Opening', category: 'Solde initial', status: 'Completed' },
        })
      }
      await audit(tx, access, 'bank_account.created', 'BankAccount', account.id, { name: account.name, openingBalance })
      return account
    })
  })

export const updateBankAccount = action(bankAccountInput.extend({ accountId: id, status: z.enum(['Active', 'Archived']) }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    const account = await prisma.bankAccount.update({
      where: { id: data.accountId, companyId: company.id },
      data: { name: data.name, type: data.type, accountNumber: data.accountNumber || null, status: data.status },
    })
    await audit(prisma, access, 'bank_account.updated', 'BankAccount', account.id, { name: account.name, status: account.status })
    return account
  })

// Aligne le solde sur l'argent réellement présent, en enregistrant l'écart
// comme une opération ordinaire : elle se voit, se modifie et se supprime.
export const adjustBankAccount = action(z.object({
    accountId: id,
    expectedBalance: z.number().int(),
    actualBalance: amount,
    category: z.enum(['Apport', 'Ventes', 'Autre recette', 'Écart de caisse', 'Autre dépense']),
    date: z.string().optional(),
  }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    const account = await findActiveAccount(company.id, data.accountId)
    const actual = Math.round(data.actualBalance)
    const difference = actual - data.expectedBalance
    if (!difference) throw new UserError('Le solde est déjà juste : rien à corriger.')
    const type = difference > 0 ? 'Income' : 'Expense'
    if (['Apport', 'Ventes', 'Autre recette'].includes(data.category) !== (type === 'Income')) throw new UserError('Cette raison ne correspond pas au sens de la correction.')

    return prisma.$transaction(async (tx) => {
      // Le solde doit être celui que l'utilisateur avait sous les yeux.
      const updated = await tx.bankAccount.updateMany({ where: { id: account.id, companyId: company.id, balance: data.expectedBalance }, data: { balance: actual } })
      if (!updated.count) throw new UserError('Le solde vient de changer. Recharge la page puis recommence.')
      const transaction = await tx.transaction.create({
        data: {
          companyId: company.id, accountId: account.id, date: data.date ? parseDate(data.date) : new Date(),
          description: `${data.category === 'Apport' ? 'Apport' : 'Correction du solde'} - ${account.name}`,
          amount: Math.abs(difference), type, category: data.category, status: 'Completed',
        },
      })
      await audit(tx, access, 'bank_account.adjusted', 'BankAccount', account.id, { name: account.name, previous: data.expectedBalance, actual, category: data.category })
      return transaction
    })
  })

export const deleteBankAccount = action(z.object({ accountId: id }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    const account = await prisma.bankAccount.findFirst({
      where: { id: data.accountId, companyId: company.id },
      include: { _count: { select: { payments: true, transactions: { where: { type: { not: 'Opening' } } } } } },
    })
    if (!account) throw new UserError('Compte introuvable.')
    // Les transactions et paiements sont supprimes en cascade avec le compte :
    // un compte qui a servi doit etre archive pour garder l'historique.
    if (account._count.payments || account._count.transactions) {
      throw new UserError('Ce compte a déjà des opérations : archive-le plutôt que de le supprimer.')
    }
    await prisma.$transaction(async (tx) => {
      await audit(tx, access, 'bank_account.deleted', 'BankAccount', account.id, { name: account.name })
      await tx.bankAccount.delete({ where: { id: account.id } })
    })
    return { ok: true }
  })

export const transferBetweenAccounts = action(z.object({
    fromAccountId: id,
    toAccountId: id,
    amount: positiveAmount,
    date: z.string().optional(),
    note: shortText.optional(),
  }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    if (data.fromAccountId === data.toAccountId) throw new UserError('Choisis deux comptes différents.')
    const accounts = await prisma.bankAccount.findMany({ where: { companyId: company.id, id: { in: [data.fromAccountId, data.toAccountId] } } })
    const from = accounts.find((account) => account.id === data.fromAccountId)
    const to = accounts.find((account) => account.id === data.toAccountId)
    if (!from || !to) throw new UserError('Compte introuvable.')
    if (from.status !== 'Active' || to.status !== 'Active') throw new UserError('Un des deux comptes est archivé.')
    const amount = Math.round(data.amount)
    const date = data.date ? parseDate(data.date) : new Date()
    const reference = `VIR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
    const note = data.note ? ` (${data.note})` : ''

    return prisma.$transaction(async (tx) => {
      // Debit conditionnel : pas de virement qui mettrait le compte source a
      // decouvert, meme en cas d'operations simultanees.
      const debited = await tx.bankAccount.updateMany({ where: { id: from.id, balance: { gte: amount } }, data: { balance: { decrement: amount } } })
      if (!debited.count) throw new UserError(`Solde insuffisant sur ${from.name}.`)
      await tx.bankAccount.update({ where: { id: to.id }, data: { balance: { increment: amount } } })
      await tx.transaction.create({ data: { companyId: company.id, accountId: from.id, date, description: `Virement vers ${to.name}${note}`, amount, type: 'TransferOut', category: 'Virement', reference, status: 'Completed' } })
      await tx.transaction.create({ data: { companyId: company.id, accountId: to.id, date, description: `Virement depuis ${from.name}${note}`, amount, type: 'TransferIn', category: 'Virement', reference, status: 'Completed' } })
      await audit(tx, access, 'bank_account.transfer', 'BankAccount', from.id, { from: from.name, to: to.name, amount, reference })
      return { reference }
    })
  })

// Une opération créée par une facture, un achat, la caisse ou la paie se corrige
// depuis ce document, pas ici.
async function findManualTransaction(companyId: string, transactionId: string) {
  const transaction = await prisma.transaction.findFirst({
    where: { id: transactionId, companyId },
    include: { _count: { select: { payments: true } }, posTicket: { select: { id: true } }, payroll: { select: { id: true } } },
  })
  if (!transaction) throw new UserError('Opération introuvable.')
  if (transaction._count.payments || transaction.posTicket || transaction.payroll) {
    throw new UserError('Cette opération vient d’une facture, d’un achat, de la caisse ou de la paie : corrige-la depuis son origine.')
  }
  if (!['Income', 'Expense'].includes(transaction.type)) throw new UserError('Ce type d’opération ne se modifie pas.')
  return transaction
}

export const updateFinanceTransaction = action(z.object({
    transactionId: id,
    accountId: id,
    description: requiredText,
    amount: positiveAmount,
    category: requiredText,
    date: z.string().optional(),
    reference: shortText.optional(),
  }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    const existing = await findManualTransaction(company.id, data.transactionId)
    const account = await findActiveAccount(company.id, data.accountId)
    const amount = Math.round(data.amount)

    return prisma.$transaction(async (tx) => {
      const claimed = await tx.transaction.updateMany({ where: { id: existing.id, updatedAt: existing.updatedAt }, data: { amount } })
      if (!claimed.count) throw new UserError('Cette opération vient d’être modifiée. Recharge la page.')
      // Annule l'effet de l'ancienne opération puis applique la nouvelle.
      await tx.bankAccount.update({ where: { id: existing.accountId }, data: { balance: { increment: -signedAmount(existing.type, existing.amount) } } })
      await tx.bankAccount.update({ where: { id: account.id }, data: { balance: { increment: signedAmount(existing.type, amount) } } })
      const transaction = await tx.transaction.update({
        where: { id: existing.id },
        data: { accountId: account.id, description: data.description, amount, category: data.category, date: data.date ? parseDate(data.date) : existing.date, reference: data.reference || null },
      })
      await audit(tx, access, 'transaction.updated', 'Transaction', transaction.id, { previous: existing.amount, amount })
      return transaction
    })
  })

export const deleteFinanceTransaction = action(z.object({ transactionId: id }), async (data) => {
    const access = await requireAccess('finance.manage')
    const { company } = access
    const existing = await findManualTransaction(company.id, data.transactionId)
    await prisma.$transaction(async (tx) => {
      const removed = await tx.transaction.deleteMany({ where: { id: existing.id, updatedAt: existing.updatedAt } })
      if (!removed.count) throw new UserError('Cette opération vient d’être modifiée. Recharge la page.')
      await tx.bankAccount.update({ where: { id: existing.accountId }, data: { balance: { increment: -signedAmount(existing.type, existing.amount) } } })
      await audit(tx, access, 'transaction.deleted', 'Transaction', existing.id, { description: existing.description, amount: existing.amount, type: existing.type })
    })
    return { ok: true }
  })
