import 'dotenv/config'
import { prisma } from '../src/server/db'
import { hashPassword } from '../src/server/password'
import { createDevSongue } from '../src/server/setup'

// Données de démonstration pour le développement. Refusées en production et sur
// une base qui contient déjà quelque chose.
const demo = { name: 'Démo DevSongue', email: 'demo@devsongue.test', password: 'demo-devsongue-local' }

const daysAgo = (days: number, hour = 11) => { const date = new Date(); date.setDate(date.getDate() - days); date.setHours(hour, 0, 0, 0); return date }

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Les données de démonstration sont refusées en production.')
  if ((await prisma.user.count()) || (await prisma.company.count())) throw new Error('La base contient déjà des données : rien n’a été ajouté.')
  const passwordHash = await hashPassword(demo.password)

  await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { name: demo.name, email: demo.email, passwordHash, isOwner: true, emailVerifiedAt: new Date() } })
    const company = await createDevSongue(tx, user.id, { currency: 'XOF', phone: '+225 01 02 03 04 05', address: 'Abidjan' })
    const companyId = company.id
    const cash = await tx.bankAccount.findFirstOrThrow({ where: { companyId } })
    const bank = await tx.bankAccount.create({ data: { companyId, name: 'Banque', type: 'Checking', currency: 'XOF', posKey: 'card' } })
    await tx.bankAccount.create({ data: { companyId, name: 'Mobile money', type: 'MobileMoney', currency: 'XOF', posKey: 'mobile' } })
    await tx.company.update({ where: { id: companyId }, data: { taxRegime: 'TEE' } })

    const [accessories, services] = await Promise.all([
      tx.category.create({ data: { companyId, name: 'Accessoires', type: 'Product' } }),
      tx.category.create({ data: { companyId, name: 'Prestations', type: 'Service' } }),
    ])
    const products = [
      ['Clavier sans fil', 15000, 9000, 24, 5], ['Souris optique', 6000, 3200, 40, 10], ['Câble HDMI 2 m', 4500, 1800, 3, 8], ['Clé USB 64 Go', 8000, 4500, 0, 10], ['Casque audio', 22000, 13500, 12, 4],
    ] as const
    for (const [index, [name, price, cost, stock, minStockLevel]] of products.entries()) {
      await tx.catalogItem.create({ data: { companyId, categoryId: accessories.id, sku: `PROD-${String(index + 1).padStart(4, '0')}`, name, type: 'Product', price, cost, stock, minStockLevel, status: 'Active' } })
    }
    await tx.catalogItem.create({ data: { companyId, categoryId: services.id, sku: 'SERV-0001', name: 'Création de site web', type: 'Service', price: 350000, status: 'Active' } })
    await tx.catalogItem.create({ data: { companyId, categoryId: services.id, sku: 'SERV-0002', name: 'Maintenance mensuelle', type: 'Service', price: 50000, status: 'Active' } })

    for (const [name, phone] of [['Boutique Awa', '+225 07 00 00 00 01'], ['Cabinet Kouamé', '+225 07 00 00 00 02'], ['École Les Palmiers', '+225 07 00 00 00 03']]) await tx.customer.create({ data: { companyId, name, phone } })
    await tx.vendor.create({ data: { companyId, name: 'Grossiste Plateau', category: 'Électronique', owner: 'M. Bamba', city: 'Abidjan', email: '', phone: '+225 07 00 00 00 05', contract: '', paymentTerms: '30 jours', spend: '', orders: 0, onTime: 100, quality: 100, risk: 'Faible', status: 'Actif', nextReview: '' } })
    for (const [firstName, lastName, position, department, salary] of [['Aya', 'Koné', 'Vendeuse', 'Boutique', 150000], ['Yao', 'Kouassi', 'Développeur', 'Technique', 300000]] as const) {
      await tx.employee.create({ data: { companyId, firstName, lastName, position, department, salary, hireDate: daysAgo(400), status: 'Active', type: 'Full-time' } })
    }

    const balances = new Map([[cash.id, 0], [bank.id, 0]])
    const record = async (accountId: string, days: number, type: 'Income' | 'Expense', category: string, description: string, amount: number) => {
      await tx.transaction.create({ data: { companyId, accountId, date: daysAgo(days), type, category, description, amount } })
      balances.set(accountId, balances.get(accountId)! + (type === 'Income' ? amount : -amount))
    }
    await record(bank.id, 330, 'Income', 'Apport', 'Apport du gérant', 2_000_000)
    for (let month = 10; month >= 0; month -= 1) {
      await record(bank.id, month * 30 + 4, 'Income', 'Prestations', 'Projet client', 400_000 + (month % 4) * 90_000)
      await record(bank.id, month * 30 + 3, 'Expense', 'Loyer', 'Loyer du local', 150_000)
      await record(bank.id, month * 30 + 2, 'Expense', 'Salaires', 'Salaires', 220_000)
    }
    for (let day = 28; day >= 1; day -= 3) await record(cash.id, day, 'Income', 'Ventes', 'Vente comptoir', 18_000 + (day % 5) * 7_000)
    for (const [id, balance] of balances) await tx.bankAccount.update({ where: { id }, data: { balance } })
  }, { timeout: 60_000 })
  console.log('Données de démonstration ajoutées. Identifiants : voir prisma/seed.ts')
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1 }).finally(() => process.exit())
