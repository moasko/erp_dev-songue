# Architecture

## Une seule entreprise

L'application ne sert que DevSongue. Les tables gardent une colonne `companyId`, héritée de la version multi-entreprises : `src/server/company.ts` fournit toujours le même identifiant. Continue à filtrer par `companyId` dans les requêtes, l'intégrité des données en dépend.

## Où se trouve quoi

| Dossier | Contenu |
| --- | --- |
| `src/app` | Routes. `(app)` demande une connexion, `(auth)` non. |
| `src/server/queries` | Lectures, appelées par les pages |
| `src/server/actions` | Écritures (server actions), appelées par les écrans |
| `src/views` | Écrans interactifs |
| `src/components` | Éléments partagés, dont `ui.tsx` et le menu `navigation.ts` |
| `src/utils` | Fonctions sans accès à la base |

Une page lit ses données dans `queries` et les passe à une vue. La vue appelle une action, puis `router.refresh()`.

## Règles à respecter

- **Droits.** Chaque lecture et chaque action commence par `requireAccess('permission')`, qui vérifie la session, le rôle et le module. Masquer un bouton avec `<Can>` n'est qu'un confort.
- **Entrées.** Toute action passe par `action(schéma, …)`. Seules les `UserError` arrivent telles quelles à l'écran, les autres erreurs restent dans les journaux du serveur.
- **Argent.** Les montants sont des entiers dans la devise, sans décimales, malgré le suffixe `Cents` de certaines colonnes. Le solde d'un compte change dans la même transaction que l'opération qui l'explique : il est toujours égal à la somme de ses opérations.
- **Stock.** Il change par `moveStock` seulement : vente en caisse, facture émise ou annulée, achat reçu ou annulé, comptage. Un brouillon ne touche pas au stock.
- **Comptes de la caisse.** `BankAccount.posKey` désigne le compte des espèces, du mobile money et de la carte. Le nom reste libre.
- **Écritures simultanées.** Stock, paiements, clôture et numérotation utilisent une mise à jour conditionnelle ou un verrou. `tests/flows.test.ts` le vérifie.
- **Historique.** Un ticket remboursé reste compté dans sa session, le remboursement est une opération séparée. Une facture émise s'annule, elle ne se supprime pas.
- **Journal.** Toute écriture appelle `audit(…)` dans sa transaction. Ajoute le libellé dans `src/utils/auditLabels.ts`.

## Connexion

Les mots de passe sont hachés avec scrypt. Les jetons de session, d'invitation et de réinitialisation ne sont stockés que hachés. Le cookie est `httpOnly`, et `secure` en production sauf si `APP_BASE_URL` commence par `http://`. Les échecs de connexion sont comptés en base (`LoginAttempt`). Le cache de session vit en mémoire de chaque copie de l'application : un accès retiré peut survivre 5 secondes sur Vercel, 30 secondes ailleurs si plusieurs copies tournent.

## Dates

Une journée suit le fuseau `TZ` du serveur. Les congés et présences sont des jours de calendrier, enregistrés à minuit UTC.
