# Étape 1 « Comptes et biens » — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** rattacher chaque donnée à un compte bailleur et à un bien, et faire passer tous les accès aux baux, états des lieux, photos et quittances par un point d'accès unique filtré selon la personne connectée. L'app continue de fonctionner exactement comme avant pour le bail actuel.

**Architecture :**
- Des tables nouvelles : `Account`, `AccountMember`, `Property`, `Unit`, `LeaseTenant`.
- Deux colonnes nouvelles : `Lease.propertyId` (rendue obligatoire après la reprise) et `Annex.propertyId`.
- Une migration SQL reprend les données existantes dans un compte « historique » gratuit à vie.
- Les fonctions `getLease()` et `getInventory()`, aujourd'hui sans argument (`findFirst`), prennent désormais la personne connectée et ne renvoient que ce qu'elle a le droit de voir. Toutes les recherches « le locataire » / « le bailleur » globales deviennent relatives au bail.

**Tech stack :** Next.js 15 (App Router), Prisma 6 / PostgreSQL, iron-session, vitest (base `habitat_test`, port 5544).

**Spec :** `docs/superpowers/specs/2026-12-01-habitat-saas-design.md` (§4, §5.1, §5.2, §6 étape 1).

## Global Constraints

- **Aucune ligne existante supprimée ni modifiée**, en dehors de l'ajout de `propertyId` sur `Lease` et `Annex`. Pas de `DROP`, pas de `DELETE` dans la migration.
- La migration est **additive** et s'applique au démarrage (`prisma migrate deploy` dans `npm start`). Elle doit réussir sur une base vide (tests, dev neuf) et sur la base de production (1 bail).
- Les PDF existants ne sont jamais régénérés. Les clés R2 existantes restent valides telles quelles en base.
- Les nouvelles clés R2 sont préfixées : `accounts/<accountId>/…`.
- Accès refusé à un objet d'un autre compte → **404** (jamais 403 : on ne révèle pas qu'il existe).
- Le dépôt est public : aucune copie de la base de production, aucun dump, aucune donnée personnelle hors de `private/` (gitignoré). Vérifier avec `git check-ignore`.
- Libellés et messages visibles en français, dans le ton de l'interface actuelle.
- Commits fréquents sur `main`. **Ne pas pousser ni déployer** sans le « go » explicite du porteur du projet (Task 7).

## Review Focus

1. **Le locataire actuel, après la migration** : il se connecte avec son identifiant `locataire-XXXX` (ou son email vérifié) et son mot de passe, voit son bail signé, son état des lieux, ses photos et ses quittances. Il ne doit pas repasser par la première connexion. Couvert par `scripts/verify-tenancy.ts` (Task 1) et par la vérification manuelle (Task 7).
2. **Une URL par identifiant** (`/api/photos/<id>`, `/api/receipts/<id>/download`, `/api/receipts/<id>/email`) ouverte par une personne d'un autre compte : 404, aucune redirection vers R2. Tests dans la Task 4 et la Task 5.
3. **Le bouton « créer l'accès locataire » une fois le bail signé** : aujourd'hui il supprime tous les locataires de la base. Après cette étape, il est refusé (409) dès que le bail est signé, et il ne touche jamais les locataires d'un autre bail. Test dans la Task 4.
4. **Un ancien identifiant bailleur** (plusieurs utilisateurs `OWNER` en base, l'identifiant ayant changé) : la migration les rattache tous au compte historique, et le bailleur connecté avec l'identifiant de `OWNER_USERNAME` garde l'accès, même s'il est créé après la migration par `ensureOwner()`. Test dans la Task 2.
5. **Base avec plus d'un bail** (cas qui ne devrait pas exister) : la migration s'arrête avec un message clair au lieu de rattacher tous les locataires à tous les baux. Vérifié dans la Task 1.

---

### Task 1 : schéma, migration de reprise, vérification des invariants

**Files :**
- Modify : `prisma/schema.prisma`
- Create : `prisma/migrations/20261202090000_accounts_properties/migration.sql`
- Create : `scripts/verify-tenancy.ts` (contrôle des invariants après migration, réutilisé sur la copie de la production)
- Create : `scripts/migration-rehearsal.sh` (crée une base à l'état « avant », la remplit, applique la migration, lance la vérification)
- Create : `private/migration-fixture.sql` (fixture locale : un bail, un état des lieux, deux bailleurs, un locataire, une annexe, une quittance ; données fictives)
- Modify : `scripts/seed.ts`, `scripts/upload-annexes.ts`, `tests/helpers.ts`

**Interfaces :**
- Produces (Prisma) :
  - `enum RentalMode { ENTIER CHAMBRES }` et `enum LeaseType { MEUBLE VIDE }`
  - `model Account { id String @id @default(cuid()); name String; billingExempt Boolean @default(false); createdAt DateTime @default(now()); members AccountMember[]; properties Property[] }`
  - `model AccountMember { accountId String; userId String; account Account @relation(fields:[accountId], references:[id]); @@id([accountId, userId]); @@index([userId]) }`. Pas de relation Prisma vers `User`, pour ne pas toucher au modèle `User` existant ; une clé étrangère SQL suffit.
  - `model Property { id String @id @default(cuid()); accountId String; account Account @relation(...); label String; address String; rentalMode RentalMode @default(ENTIER); defaultLeaseType LeaseType @default(MEUBLE); createdAt DateTime @default(now()); units Unit[]; leases Lease[]; @@index([accountId]) }`
  - `model Unit { id String @id @default(cuid()); propertyId String; property Property @relation(...); label String; position Int @default(0) }`
  - `Lease` gagne `propertyId String` (obligatoire), `unitId String?` et `type LeaseType @default(MEUBLE)`, avec leurs relations.
  - `model LeaseTenant { leaseId String; userId String; @@id([leaseId, userId]); @@index([userId]) }`
  - `Annex` gagne `propertyId String?`.
- Produces (code) :
  - `seed(input: { conditions: LeaseConditions }, opts?: { accountId?: string }): Promise<Lease>` : crée le compte (par défaut `LEGACY_ACCOUNT_ID`, `billingExempt: true`) et le bien, puis le bail et l'état des lieux s'ils manquent. Comportement idempotent inchangé.
  - Constante `LEGACY_ACCOUNT_ID = "acc_legacy"`, exportée depuis `src/lib/access.ts`. Le fichier est créé ici avec seulement cette constante et complété dans la Task 2.

- [ ] **Step 1 : écrire `scripts/verify-tenancy.ts`.** Il lit `DATABASE_URL`, affiche les nombres de lignes de chaque table et sort en erreur (code 1) si l'un de ces invariants est faux :
  - chaque `Lease` a un `propertyId` qui existe ;
  - chaque `Property` a un `Account` qui existe ;
  - chaque `User` `OWNER` est membre d'au moins un compte ;
  - chaque `User` `TENANT` est dans `LeaseTenant` ;
  - chaque `Annex` a un `propertyId` dès qu'un bien existe ;
  - chaque `Inventory`, `RentReceipt`, et `Photo` (via `Inventory`) remonte à un bail existant ;
  - le compte `acc_legacy` a `billingExempt = true`.

  Avec `--expect <fichier.json>`, il compare aussi les nombres de lignes des tables existantes (`User`, `Lease`, `Signature`, `Inventory`, `Photo`, `Annex`, `RentReceipt`) à ceux enregistrés avant la migration, et échoue sur toute différence. Avec `--snapshot <fichier.json>`, il enregistre ces nombres.
- [ ] **Step 2 : écrire `scripts/migration-rehearsal.sh <DATABASE_URL> [fichier.sql]`.** Il :
  1. applique les migrations jusqu'à `20261201100000_rent_receipts` ;
  2. charge le fichier SQL (par défaut `private/migration-fixture.sql`) ;
  3. lance `verify-tenancy --snapshot private/rehearsal-before.json` ;
  4. applique toutes les migrations ;
  5. lance `verify-tenancy --expect private/rehearsal-before.json`.

  Pour l'étape 1 : copier `prisma/schema.prisma` et les trois anciens dossiers de migration dans un répertoire temporaire, puis lancer `prisma migrate deploy --schema` sur cette copie.
- [ ] **Step 3 : écrire `private/migration-fixture.sql`** (données fictives) :
  - deux `User` `OWNER` (`bailleur`, `ancien-bailleur`) et un `User` `TENANT` vérifié ;
  - un `Lease` verrouillé dont les conditions ont `dwellingSummary = "Appartement T2 — 45 m²"` et `address = "1 rue Test, 31000 Toulouse"` ;
  - un `Inventory`, une `Photo`, une `Signature`, une `Annex` et une `RentReceipt`.
- [ ] **Step 4 : lancer la répétition sur une base neuve.**
  Run : `docker exec habitat-pg createdb -U habitat habitat_migcheck && scripts/migration-rehearsal.sh postgresql://habitat:pg@localhost:5544/habitat_migcheck`
  Expected : échec à l'étape 4 (la migration n'existe pas encore).
- [ ] **Step 5 : modifier `schema.prisma` et écrire la migration à la main.** L'ordre dans le SQL :
  1. créer les enums et les tables ;
  2. ajouter `Lease.propertyId` **nullable**, `Lease.unitId` et `Lease.type`, puis `Annex.propertyId` ;
  3. bloc `DO $$ … $$` qui fait `RAISE EXCEPTION 'Reprise impossible : % baux trouvés, 1 attendu au plus'` si `(SELECT count(*) FROM "Lease") > 1` ;
  4. si un `Lease` ou un `User` `OWNER` existe : `INSERT` du compte `acc_legacy` (nom `'Compte principal'`, `billingExempt = true`) ;
  5. `INSERT INTO "AccountMember"` de tous les `User` `role = 'OWNER'` ;
  6. un `Property` par bail, avec :
     - `id` = `'prop_' || "Lease".id` ;
     - `label` = `split_part(conditions->>'dwellingSummary', ' — ', 1)`, ou `'Mon logement'` si vide ;
     - `address` = `conditions->>'address'` ;
  7. `UPDATE "Lease" SET "propertyId" = 'prop_' || id` ;
  8. `UPDATE "Annex" SET "propertyId" = (SELECT id FROM "Property" LIMIT 1)` ;
  9. `INSERT INTO "LeaseTenant"` de chaque `User` `TENANT` avec le seul bail ;
  10. `ALTER TABLE "Lease" ALTER COLUMN "propertyId" SET NOT NULL` ;
  11. clés étrangères et index **uniquement sur les nouvelles colonnes et tables**, y compris `AccountMember.userId` → `User.id` et `LeaseTenant.userId` → `User.id`, `LeaseTenant.leaseId` → `Lease.id`.

  Vérifier ensuite que le schéma Prisma correspond à la base : `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url postgresql://habitat:pg@localhost:5544/habitat_shadow --exit-code` doit sortir avec 0. Utiliser une base `habitat_shadow` dédiée, **jamais `habitat_test`**.
- [ ] **Step 6 : relancer la répétition.**
  Run : `docker exec habitat-pg dropdb -U habitat habitat_migcheck && docker exec habitat-pg createdb -U habitat habitat_migcheck && scripts/migration-rehearsal.sh postgresql://habitat:pg@localhost:5544/habitat_migcheck`
  Expected : invariants OK, mêmes nombres de lignes avant et après. Vérifier aussi qu'un fichier de fixture avec deux baux fait échouer la migration avec « Reprise impossible : 2 baux trouvés ».
- [ ] **Step 7 : mettre à jour `seed()`, `upload-annexes.ts` et `tests/helpers.ts`.**
  - `upload-annexes.ts` renseigne `propertyId` avec le bien du compte historique.
  - `resetDb()` ajoute `"Account","AccountMember","Property","Unit","LeaseTenant"` au `TRUNCATE`.

  Run : `npm test`
  Expected : les 89 tests passent.
- [ ] **Step 8 : commit.** Vérifier d'abord que les fichiers de `private/` sont ignorés : `git check-ignore private/migration-fixture.sql private/rehearsal-before.json` doit afficher les deux chemins. Puis :
  `git add prisma scripts tests/helpers.ts src/lib/access.ts && git commit -m "feat(comptes): comptes, biens, rattachement des baux et reprise des données existantes"`

### Task 2 : point d'accès unique

**Files :**
- Modify : `src/lib/access.ts`, `src/lib/lease/store.ts`, `src/lib/inventory/store.ts`, `src/lib/auth.ts` (`ensureOwner`)
- Create : `tests/access.test.ts`, `tests/fixtures.ts`

**Interfaces :**
- Consumes : tables de la Task 1, `LEGACY_ACCOUNT_ID`.
- Produces :
  - `type Actor = Pick<User, "id" | "role">`
  - `accountIdsOf(userId: string): Promise<string[]>`
  - `leaseIdsOf(actor: Actor): Promise<string[]>`
    - pour un `OWNER` : les baux des biens de ses comptes ;
    - pour un `TENANT` : ses lignes `LeaseTenant`.
  - `accountKey(accountId: string, key: string): string`, qui renvoie `` `accounts/${accountId}/${key}` ``.
  - `getLease(actor: Actor, leaseId?: string): Promise<LeaseView>`. `LeaseView` gagne `propertyId: string` et `accountId: string`.
    - Sans `leaseId` : s'il y a 0 bail accessible → 404 « Aucun bail » ; s'il y en a exactement 1 → ce bail ; s'il y en a plusieurs → 409 « Plusieurs baux : précisez lequel ».
    - Avec un `leaseId` non accessible → 404 « Aucun bail ».
  - `getInventory(actor: Actor, leaseId?: string): Promise<InventoryView>`, qui passe par `getLease(actor, leaseId)` puis renvoie l'état des lieux de ce bail (404 « Aucun état des lieux » sinon). `InventoryView` gagne `accountId: string`.
  - `ensureOwner()` rattache en plus l'utilisateur `OWNER_USERNAME` au compte `LEGACY_ACCOUNT_ID` s'il existe (`upsert` de `AccountMember`).
  - `tests/fixtures.ts` :
    - `makeAccount(label: string): Promise<{ accountId: string; owner: User; tenant: User; lease: Lease; inventory: Inventory }>` crée un compte complet et indépendant (bailleur membre, bien, bail, état des lieux, locataire lié par `LeaseTenant`) ;
    - `as(user: User)` remplit la session mockée.

- [ ] **Step 1 : écrire les tests qui échouent** dans `tests/access.test.ts`. Avec `a = makeAccount("A")` et `b = makeAccount("B")` :
  - `getLease(a.owner)` renvoie `a.lease.id` ;
  - `getLease(a.tenant)` renvoie `a.lease.id` ;
  - `getLease(a.owner, b.lease.id)` est rejeté avec le statut 404 ;
  - `getLease(a.tenant, b.lease.id)` est rejeté avec le statut 404 ;
  - `getInventory(b.tenant)` renvoie `b.inventory.id` ;
  - après `seed(example)` puis `ensureOwner()`, `getLease(<bailleur env>)` réussit (cas de l'identifiant bailleur créé après la migration) ;
  - un bailleur membre de deux biens qui ont chacun un bail obtient 409 sans `leaseId`.
- [ ] **Step 2 : lancer les tests.**
  Run : `npx vitest run tests/access.test.ts`
  Expected : échec (`makeAccount` et la nouvelle signature n'existent pas).
- [ ] **Step 3 : implémenter `access.ts`, les nouvelles signatures de `getLease` et `getInventory`, et `ensureOwner`.**
- [ ] **Step 4 : relancer les tests d'accès.**
  Run : `npx vitest run tests/access.test.ts`
  Expected : PASS. Le reste de la suite ne compile plus à cause des appelants : c'est attendu, la Task 3 les corrige. **Ne pas committer avant que `npx tsc --noEmit` passe.** Si l'exécutant veut des commits séparés, fusionner les Tasks 2 et 3 en un seul commit.

### Task 3 : bail, quittances et première connexion passent par le point d'accès

**Files :**
- Modify : `src/lib/auth.ts`, `src/lib/onboarding.ts`, `src/lib/lease/ready.ts`, `src/lib/lease/finalize.ts`, `src/lib/receipt/issue.ts`
- Modify : toutes les routes `src/app/api/lease/*`, `src/app/api/receipts/**`, `src/app/api/tenant-access/route.ts`, `src/app/api/me/initials/route.ts`
- Modify : les tests existants qui appellent les fonctions modifiées (`tests/receipts.test.ts`, `onboarding.test.ts`, `lease-api.test.ts`, `auth.test.ts`, `finalize-lease.test.ts`)
- Test : `tests/access.test.ts`

**Interfaces :**
- Consumes : `getLease(actor, leaseId?)`, `accountKey`, `LeaseView.accountId`.
- Produces (remplacent les versions globales) :
  - `leaseTenants(leaseId: string): Promise<User[]>` : les locataires actifs du bail, via `LeaseTenant`.
  - `leaseOwners(lease: LeaseView): Promise<User[]>` : les membres actifs du compte du bail, celui de `OWNER_USERNAME` en premier. Remplace `ownerUser()`.
  - `partiesInitials(lease: LeaseView): Promise<{ OWNER: string | null; TENANT: string | null }>`
  - `verifyTenantPassword(leaseId: string, password: string): Promise<boolean>`
  - `createTenantAccess(lease: LeaseView): Promise<{ username: string; password: string }>`
    - 409 « Le bail est signé : l'accès locataire ne peut plus être remplacé » si `lease.lockedAt` est renseigné ;
    - sinon, retire de ce bail les locataires existants (lignes `LeaseTenant`). Il ne supprime un `User` que s'il n'est rattaché à aucun autre bail.
  - `finalizeLeaseIfReady(lease: LeaseView)`
  - `finalizeLease(lease: LeaseView, deps)` et `emailLease(lease: LeaseView, deps)` : ils reçoivent la vue et ne rechargent plus le bail. Les annexes sont filtrées par `propertyId: lease.propertyId`. La clé du PDF devient `accountKey(lease.accountId, "leases/<id>/bail-signe.pdf")`.
  - `issueReceipt(lease: LeaseView, input: IssueInput, deps)` et `resendReceipt(lease: LeaseView, id: string, deps)`.
    - `resendReceipt` : 404 si `receipt.leaseId !== lease.id`.
    - L'email du locataire vient de `leaseTenants(lease.id)`.
    - Clé du PDF : `accountKey(lease.accountId, "receipts/<leaseId>/quittance-<period>.pdf")`.
  - `verifyEmailCode(user, code)` agit sur le bail de ce locataire, via `getLease(user)`.
- Chaque route fait `const user = await requireRole(...)` puis `getLease(user)`.
- Les routes `receipts/[id]/*` chargent la quittance, puis appellent `getLease(user, receipt.leaseId)` (404 si non accessible) avant toute redirection ou tout envoi.

- [ ] **Step 1 : ajouter les tests qui échouent** à `tests/access.test.ts`, avec `a` et `b` créés par `makeAccount` et des quittances émises sur chaque bail :
  - en tant que `a.tenant`, GET `/api/receipts/<quittance de b>/download` renvoie 404 sans en-tête `Location` ;
  - en tant que `a.owner`, POST `/api/receipts/<quittance de b>/email` renvoie 404 et aucun mail n'est envoyé ;
  - GET `/api/receipts` en tant que `a.owner` ne liste que les quittances de `a` ;
  - en tant que `a.owner`, POST `/api/tenant-access` sur le bail signé de `a` renvoie 409, et `b.tenant` existe toujours ;
  - sur un bail `a` non signé, POST `/api/tenant-access` crée un nouveau locataire lié à `a`, et `b.tenant` existe toujours ;
  - `partiesInitials(<vue du bail de b>)` ne renvoie pas les initiales de `a.tenant` ;
  - une quittance émise reçoit une `pdfKey` qui commence par `accounts/<a.accountId>/receipts/`.
- [ ] **Step 2 : lancer les tests.**
  Run : `npx vitest run tests/access.test.ts`
  Expected : FAIL.
- [ ] **Step 3 : implémenter les signatures ci-dessus**, puis adapter les routes et les tests existants. Les tests existants gardent leurs assertions ; seuls les appels changent (passer la vue du bail ou la personne).
- [ ] **Step 4 : lancer les tests et le contrôle de types.**
  Run : `npx tsc --noEmit && npx vitest run tests/access.test.ts tests/receipts.test.ts tests/lease-api.test.ts tests/onboarding.test.ts tests/auth.test.ts tests/finalize-lease.test.ts`
  Expected : PASS.

### Task 4 : état des lieux et photos passent par le point d'accès

**Files :**
- Modify : `src/lib/inventory/ready.ts`, `src/lib/inventory/finalize.ts`, toutes les routes `src/app/api/inventory/*`, `src/app/api/photos/**`
- Modify : `tests/inventory-api.test.ts`, `tests/inventory-finalize.test.ts`, `tests/photos-api.test.ts`, `tests/tenant-edl.test.ts`
- Test : `tests/access.test.ts`

**Interfaces :**
- Consumes : `getInventory(actor, leaseId?)`, `leaseOwners`, `leaseTenants`, `partiesInitials(lease)`, `accountKey`.
- Produces :
  - `finalizeInventoryIfReady(inv: InventoryView)`
  - `finalizeInventory(inv: InventoryView, deps)`, avec la clé du PDF `accountKey(inv.accountId, "inventories/<id>/edl-entree.pdf")`
  - `emailInventory(inv: InventoryView, deps)`
  - Clé des nouvelles photos : `accountKey(inv.accountId, "inventories/<id>/<phase>/<section>/<cuid>.jpg")`. Le contrôle de préfixe dans `api/photos/route.ts` accepte le nouveau préfixe **et** l'ancien (`inventories/<id>/…`).
  - `inventory/sign` : le signataire bailleur vient de `leaseOwners`, le signataire locataire de `leaseTenants`.
  - `inventory/remind` : le destinataire vient de `leaseTenants`.
  - `photos/[id]` : charge la photo, puis son état des lieux, puis appelle `getInventory(user, inventory.leaseId)` ; 404 si la photo n'est pas accessible.

- [ ] **Step 1 : ajouter les tests qui échouent :**
  - en tant que `a.tenant`, GET `/api/photos/<photo de b>` renvoie 404 sans en-tête `Location` ;
  - en tant que `a.owner`, PUT `/api/inventory/values` modifie l'état des lieux de `a` et laisse celui de `b` intact ;
  - une photo présignée par `a.owner` a une clé qui commence par `accounts/<a.accountId>/inventories/` et peut être enregistrée via POST `/api/photos` ;
  - une photo existante à l'ancienne clé `inventories/<id>/ENTREE/…` reste lisible par son propriétaire (redirection 302).
- [ ] **Step 2 : lancer les tests.**
  Run : `npx vitest run tests/access.test.ts`
  Expected : FAIL.
- [ ] **Step 3 : implémenter.** Il ne doit plus rester d'appel global : `grep -rn 'findFirst({ where: { role\|getLease()\|getInventory()' src` ne doit plus rien renvoyer.
- [ ] **Step 4 : lancer toute la suite.**
  Run : `npx tsc --noEmit && npm test && npm run lint`
  Expected : tous les tests passent. Le lint ne montre que l'avertissement `alt` déjà connu de react-pdf.
- [ ] **Step 5 : commit (Tasks 2 à 4).**
  `git add src tests && git commit -m "feat(comptes): point d'accès unique filtré par compte, plus aucun accès global au bail"`

### Task 5 : tableau de bord « Mes biens »

**Files :**
- Create : `src/app/api/properties/route.ts`, `src/app/biens/page.tsx`, `tests/properties.test.ts`
- Modify : `src/components/AppShell.tsx` (clé de navigation `"biens"`, en premier pour le bailleur, avec une icône maison), `src/middleware.ts` (ajouter `/biens` au matcher ; un locataire qui ouvre `/biens` est redirigé vers `/bail`), `src/app/api/login/route.ts` (le bailleur arrive sur `/biens`)

**Interfaces :**
- Consumes : `accountIdsOf`.
- Produces : GET `/api/properties` (`OWNER` seulement) renvoie
  `{ properties: { id: string; label: string; address: string; rentalMode: "ENTIER" | "CHAMBRES"; leases: { id: string; status: "BROUILLON" | "SIGNE"; tenantNames: string }[] }[] }`.
  `status` vaut `SIGNE` si `lockedAt` est renseigné. `tenantNames` vient de `conditions.tenantName`.
- La page `/biens` affiche une carte par bien : libellé, adresse, badge « En entier » ou « Par chambres », et pour chaque bail le nom du locataire, un badge « Signé » ou « Brouillon » et un bouton « Ouvrir » vers `/admin`. Les cartes suivent le style actuel (`card`, `badge`, mobile d'abord). Si le compte n'a aucun bien : « Aucun bien pour l'instant. »

- [ ] **Step 1 : écrire les tests qui échouent :**
  - en tant que `a.owner`, GET `/api/properties` renvoie exactement un bien, celui de `a` ;
  - en tant que `a.tenant`, la même requête renvoie 403 ;
  - après `seed(example)`, le bien historique s'appelle `"T2 meublé de 40 m²"`. `seed()` applique la même règle que la migration : le texte de `dwellingSummary` avant le premier « — », ou « Mon logement » s'il est vide.
- [ ] **Step 2 : lancer les tests.**
  Run : `npx vitest run tests/properties.test.ts`
  Expected : FAIL.
- [ ] **Step 3 : implémenter la route, la page, la navigation, le middleware et la redirection après connexion.**
- [ ] **Step 4 : lancer les tests, puis vérifier à la main.**
  Run : `npx vitest run tests/properties.test.ts && npm run dev`. Dans un navigateur, sur `http://127.0.0.1:3000` :
  - le bailleur se connecte, arrive sur « Mes biens », voit son bien et ouvre le tableau de bord ;
  - le bail, l'état des lieux et les quittances s'affichent comme avant ;
  - le locataire de dev se connecte et voit son bail et ses quittances.
- [ ] **Step 5 : commit.**
  `git add src tests && git commit -m "feat(comptes): tableau de bord « Mes biens »"`

### Task 6 : revue de la branche

- [ ] **Step 1 : relire tout le diff depuis le commit de la conception (`3b631f0`)** en cherchant :
  - un accès à `db.lease`, `db.inventory`, `db.photo`, `db.rentReceipt`, `db.annex` ou `db.signature` qui ne part pas d'un objet obtenu par `getLease` ou `getInventory` ;
  - une réponse 403 qui révélerait l'existence d'un objet d'un autre compte.

  Run : `grep -rn "db\.\(lease\|inventory\|photo\|rentReceipt\|annex\)\.find" src`. Chaque résultat doit être justifié : un filtre par `id` d'un objet déjà autorisé, ou le code d'accès lui-même.
- [ ] **Step 2 : corriger, relancer `npm test`, puis committer.**

### Task 7 : répétition sur une copie de la production, puis déploiement (sur « go » explicite)

**Files :** aucun fichier du dépôt. Les fichiers de cette tâche vont dans `private/` (gitignoré) et sont supprimés à la fin.

- [ ] **Step 1 : sauvegarder la production.**
  Run : `railway run --service web -- sh -c 'pg_dump --no-owner --format=custom "$DATABASE_URL"' > private/prod-backup-2026-12-02.dump`
  Expected : un fichier non vide. Le garder **hors du dépôt** jusqu'à la fin de l'étape 2. `git check-ignore` doit afficher son chemin.
- [ ] **Step 2 : restaurer dans `habitat_prodcopy` et répéter la migration.**
  Run : `docker exec habitat-pg createdb -U habitat habitat_prodcopy && pg_restore --no-owner -d postgresql://habitat:pg@localhost:5544/habitat_prodcopy private/prod-backup-2026-12-02.dump`, puis `npx tsx scripts/verify-tenancy.ts --snapshot private/prod-before.json`, puis `DATABASE_URL=…/habitat_prodcopy npx prisma migrate deploy`, puis `npx tsx scripts/verify-tenancy.ts --expect private/prod-before.json` (avec `DATABASE_URL` pointant sur `habitat_prodcopy`).
  Expected : invariants OK, mêmes nombres de lignes, 1 compte, 1 bien, le locataire actuel dans `LeaseTenant`, tous les utilisateurs `OWNER` membres du compte.
- [ ] **Step 3 : démarrer l'app sur la copie** (`DATABASE_URL=…/habitat_prodcopy`, R2 **non** configuré : les fichiers ne sont pas nécessaires). Vérifier en se connectant comme bailleur que « Mes biens » affiche le vrai bien et que le bail apparaît « signé », avec les signatures et les quittances.
- [ ] **Step 4 : demander le « go » au porteur du projet.** Lui montrer le résultat de la répétition. **Ne rien pousser avant sa réponse.**
- [ ] **Step 5 : après le « go », pousser et déployer.**
  Run : `git push origin main`. Si le déploiement automatique de Railway ne démarre pas, `railway up --detach`. Suivre les logs jusqu'à « migrations applied » et le démarrage de Next.
- [ ] **Step 6 : vérifier en production.**
  - Le bailleur voit « Mes biens », puis le bail signé, l'état des lieux, les photos et les quittances.
  - Télécharger le bail signé et une quittance existante (clés R2 anciennes).
  - Le porteur du projet vérifie que la connexion de son locataire fonctionne, ou le vérifie avec lui.
- [ ] **Step 7 : nettoyer.** Supprimer `habitat_prodcopy`, `habitat_migcheck` et `private/prod-before.json`. Garder le dump jusqu'à la fin de l'étape 2, puis le supprimer.
