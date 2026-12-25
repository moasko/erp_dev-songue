import 'dotenv/config'
import { prisma } from '../src/server/db'
import { hashPassword } from '../src/server/password'
import { createDevSongue } from '../src/server/setup'

// Installe DevSongue en ligne de commande, ou redonne l'accès à un compte
// existant dont le mot de passe est perdu.
// ADMIN_NAME, ADMIN_EMAIL et ADMIN_PASSWORD se passent par l'environnement :
// ne jamais écrire d'identifiants dans ce fichier.
async function main() {
  const name = process.env.ADMIN_NAME?.trim() || 'Administrateur'
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  const password = process.env.ADMIN_PASSWORD
  if (!email || !password) throw new Error('ADMIN_EMAIL et ADMIN_PASSWORD sont requis.')
  if (password.length < 10) throw new Error('ADMIN_PASSWORD doit contenir au moins 10 caractères.')
  const passwordHash = await hashPassword(password)

  const user = await prisma.user.findUnique({ where: { email } })
  if (user) {
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
      prisma.session.deleteMany({ where: { userId: user.id } }),
    ])
    console.log('Mot de passe remplacé, sessions fermées.')
    return
  }
  if (await prisma.company.count()) throw new Error('DevSongue est déjà installée : invite cette personne depuis Paramètres, Membres.')
  await prisma.$transaction(async (tx) => {
    const owner = await tx.user.create({ data: { name, email, passwordHash, isOwner: true, emailVerifiedAt: new Date() } })
    await createDevSongue(tx, owner.id, { currency: process.env.ADMIN_CURRENCY || 'XOF' })
  }, { timeout: 30_000 })
  console.log('DevSongue est installée. Tu peux te connecter.')
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1 }).finally(() => process.exit())
