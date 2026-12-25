# DevSongue

Le logiciel de gestion interne de DevSongue : caisse, devis, factures, clients, stock, achats, finance et équipe. Il sert une seule entreprise. Personne ne peut s'y inscrire : les employés entrent sur invitation, avec un rôle.

Next.js 16, React 19, TypeScript, Tailwind CSS 4, Prisma 7, PostgreSQL.

## Démarrer en local

Il faut Node.js 24 et PostgreSQL (`docker compose up -d postgres` en lance un).

```sh
cp .env.example .env
npm install
npm run db:deploy
npm run dev
```

Ouvre http://localhost:3000 : la première visite crée le compte propriétaire. Pour partir d'une base remplie, lance `npm run db:seed` avant cette étape. Les identifiants de démonstration sont dans `prisma/seed.ts`.

## Fonctions facultatives

Le menu se limite à l'essentiel. Prospects et opportunités, présences et congés s'activent dans Paramètres > Fonctions. Éteindre une fonction ne supprime aucune donnée.

## Fiscalité ivoirienne

Choisis le régime (TEE, RME, RSI, RNI) dans Paramètres > Entreprise. Seuls RSI et RNI facturent la TVA. Rapports > Fiscal Côte d'Ivoire prépare les chiffres d'une période : chiffre d'affaires, TVA, encaissements, dépenses, résultat et seuils. Les seuils et le taux sont dans `src/utils/tax.ts`, à revoir à chaque annexe fiscale. L'application n'émet pas de facture normalisée (FNE) ni de reçu normalisé (RNE).

## Mettre en ligne sur Vercel

`vercel.json` règle le format de build. Dans Vercel, ouvre Settings > Environment Variables et renseigne, pour **Production** seulement :

| Variable | Valeur |
| --- | --- |
| `DATABASE_URL` | Adresse PostgreSQL, de préférence avec pooler |
| `APP_BASE_URL` | Adresse du site en `https://`, sans / final |
| `COMPANY_SLUG` | Seulement si l'ancienne base contient plusieurs entreprises |
| `RESEND_API_KEY`, `MAIL_FROM` | Pour envoyer les e-mails |
| `R2_*` | Pour envoyer des images, voir [docs/R2.md](docs/R2.md) |

Vercel ne lance **pas** les migrations, pour ne jamais modifier la base sans sauvegarde. À chaque version qui en ajoute, avant de déployer :

1. Sauvegarde la base (`pg_dump`, ou l'outil de ton hébergeur de base).
2. Depuis ton PC, avec l'adresse directe (sans pooler) dans `DIRECT_DATABASE_URL`, lance `npm run db:deploy`.
3. Déploie.

Base neuve : lance ensuite `npm run account:create` avec `DATABASE_URL`, **avant** d'ouvrir le site. Sinon, la première personne qui ouvre `/setup` devient propriétaire.

Ne donne jamais l'adresse de la base de production aux déploiements « Preview ».

## Mettre en production sur ton serveur (Docker)

1. Dans `.env`, renseigne `POSTGRES_PASSWORD`, `APP_BASE_URL` (en `https://`) et `TZ`.
2. Crée le compte propriétaire **avant** d'ouvrir le site. Tant qu'il n'existe pas, la première personne qui ouvre `/setup` devient propriétaire.

   ```sh
   docker compose --profile app build
   docker compose --profile app run --rm migrate
   docker compose --profile app run --rm -e ADMIN_NAME -e ADMIN_EMAIL -e ADMIN_PASSWORD migrate npm run account:create
   ```

   Les trois variables `ADMIN_*` se définissent dans le terminal. Le mot de passe fait 10 caractères au moins.
3. Lance l'application, puis place un reverse proxy HTTPS devant le port 3000.

   ```sh
   docker compose --profile app up -d
   ```

`/api/health` répond 200 quand l'application et sa base fonctionnent. Sauvegarde la base chaque jour (`pg_dump`) : toutes les données y sont.

Mot de passe du propriétaire perdu : relance `account:create` avec son e-mail et un nouveau mot de passe.

## Reprendre une base de l'ancienne version

Fais une sauvegarde, puis `npm run db:deploy`. Les données sont conservées. Si la base contient plusieurs entreprises, indique celle de DevSongue dans `COMPANY_SLUG`.

## Commandes

| Commande | Rôle |
| --- | --- |
| `npm run dev` | Serveur de développement |
| `npm run build` puis `npm start` | Version de production |
| `npm run typecheck` | Vérification des types |
| `npm test` | Tests des parcours. `TEST_DATABASE_URL` doit désigner une base migrée dont le nom finit par `_test` : elle est vidée. |
| `npm run db:migrate` | Créer une migration après un changement de schéma |
| `npm run account:create` | Créer le propriétaire ou remplacer un mot de passe |

Le code est décrit dans [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), l'envoi d'images dans [docs/R2.md](docs/R2.md).
