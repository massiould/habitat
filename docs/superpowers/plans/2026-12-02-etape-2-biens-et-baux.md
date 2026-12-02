# Étape 2 « Plusieurs biens et baux » Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un bailleur crée plusieurs biens (en entier ou par chambres), avec pour chacun l'identité du bailleur, la description, la structure d'état des lieux et les annexes. Il crée des baux, y invite un ou plusieurs locataires sans supprimer l'existant, et chaque colocataire signe.

**Architecture:**
- Les données propres au bien (identité du bailleur, description du logement, modèle d'état des lieux) vivent sur `Property` / `Unit`. Elles sont **copiées** dans le bail et dans l'état des lieux à leur création, ce qui les fige pour la signature.
- Le bail visé est toujours explicite : un paramètre `bail=<leaseId>` dans l'URL des pages, transmis en `?lease=<id>` à chaque appel d'API. On n'utilise jamais un « bail courant » en session, car deux onglets pourraient alors signer le mauvais bail.
- Les champs remplis par chaque locataire vont dans `LeaseTenant.fields`. Le bail repris de l'existant garde `Lease.tenantFields`, qui n'est jamais réécrit.

**Tech Stack:** Next.js 15 App Router, Prisma 6 / PostgreSQL, iron-session, R2, vitest (base `habitat_test`, localhost:5544).

**Spec:** `docs/superpowers/specs/2026-12-01-habitat-saas-design.md` (§5.1, §5.2, §6 étape 2)

## Global Constraints

- « ne supprime en aucun cas les données actuel du locataire actuel » : aucune ligne existante supprimée ni modifiée, sauf l'ajout de colonnes et le remplissage du bien repris (`Property` de `acc_legacy`). `Lease`, `Signature`, `Inventory`, `Photo`, `RentReceipt` et `User` existants restent inchangés, et les PDF ne sont jamais régénérés.
- La migration est **additive** et rétro-compatible, et s'exécute au démarrage (`prisma migrate deploy`).
- Le dépôt est public : aucune donnée personnelle, aucun secret, aucun contenu de `private/` dans Git ni dans les tests.
- Isolation : tout accès à un bien, une chambre, un bail, un état des lieux, une annexe, une photo ou une quittance passe par un filtre de compte. Un objet hors périmètre renvoie **404**, jamais 403. Chaque nouvelle route a un test d'isolation avec deux comptes (`makeAccount`, `as` de `tests/fixtures.ts`).
- Les nouvelles clés R2 sont `accountKey(accountId, …)`, et les anciennes clés restent valides.
- Textes de l'interface en français, mobile d'abord, avec les composants existants (`AppShell`, `card`, `btn`, `notice`, `badge`, `field`).
- Le mode `CHAMBRES` n'accepte qu'un locataire par bail. Le mode `ENTIER` en accepte plusieurs (colocation à bail unique).
- On ne change la liste des locataires, les identités et les champs d'un bail **qu'avant sa signature** (`lockedAt` null). Toute modification du contenu efface les signatures déjà posées (`invalidateSignatures`), comme aujourd'hui.

## Review Focus

1. **Deux onglets ouverts sur deux baux :** chaque action vise le bail de son URL. Test : signer avec `?lease=A` ne touche pas B (Task 2).
2. **Le locataire actuel, qui n'a qu'un bail, se connecte sans `?bail=` :** il arrive sur son bail comme avant. Test : `GET /api/lease` sans paramètre renvoie 200 pour un acteur qui n'a qu'un bail (Task 2).
3. **Inviter un deuxième colocataire après la signature d'un premier :** les signatures sont effacées et le nombre de signatures attendues passe à 3. Tests (Task 5 pour l’effacement, Task 6 pour les 3 signatures).
4. **Inviter une personne déjà locataire ailleurs, par le même email :** on la rattache sans changer son mot de passe et sans rien révéler de son autre bail. Test (Task 5).
5. **Le bien repris après la migration :** son identité et sa description reproduisent le bail signé, et le bail et ses signatures restent intacts. Vérifié par `verify-tenancy --expect` sur la copie de prod (Task 1).

---

### Task 1: Schéma, migration de reprise, modèle d'état des lieux de départ

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261203090000_properties_details/migration.sql`
- Modify: `src/lib/inventory/template.ts` (ajout de `STARTER_STRUCTURE`)
- Create: `src/lib/property.ts`
- Modify: `scripts/verify-tenancy.ts`, `scripts/seed.ts`
- Test: `tests/property-model.test.ts`

**Interfaces:**
- Produces, dans le schéma :
  - `Property` : `owner Json @default("{}")` (clés `ownerName`, `ownerBirth`, `ownerStreet`, `ownerCity`, `ownerEmail`, `ownerPhone`, `iban`), `description Json @default("{}")` (les clés « logement » de `LeaseConditions` : `dwellingSummary address localisation housingType legalRegime constructionPeriod surface mainRooms otherParts hotWater privateAccessories commonParts itTech edlAddress edlLocalisation edlDescription parkingNumber`), `inventoryTemplate Json?`.
  - `Unit` : `rooms Json @default("[]")` (type `Room[]`), `description String @default("")`.
  - `LeaseTenant` : `fullName String @default("")`, `position Int @default(0)`, `fields Json @default("{}")`.
  - `Signature` : `userId String?`, avec un index sur `[docType, docId]`.
  - `Lease` : `solidarity Boolean @default(false)`.
- Produces, dans `src/lib/property.ts` :
  - `OWNER_KEYS`, `DESCRIPTION_KEYS` (`readonly string[]`) ;
  - `type PropertyOwner = Record<(typeof OWNER_KEYS)[number], string>` et `type DescriptionKey = (typeof DESCRIPTION_KEYS)[number]` ;
  - `inventoryStructureFor(property: { inventoryTemplate: unknown }, unit?: { rooms: unknown; label: string } | null): InventoryStructure`. Pour un bien en entier, renvoie le modèle du bien, ou `STARTER_STRUCTURE` s'il est null. Pour une chambre, renvoie les compteurs, clés et mobilier du modèle, avec les pièces de la chambre **en premier**, suivies des pièces du modèle, qui sont alors les parties communes.
- Produces, dans `template.ts` : `STARTER_STRUCTURE: InventoryStructure`, générique et sans élément propre au bien actuel.
  - Pièces : `entree` Entrée, `sejour` Séjour, `cuisine` Cuisine, `chambre1` Chambre, `sdb` Salle de bain, `wc` WC. Les éléments sont ceux des pièces homologues de `INVENTORY_STRUCTURE`.
  - Pas de parking, pas de « chambre d'appoint ».
  - Compteurs et clés de `INVENTORY_STRUCTURE`, sans « Télécommande parking ».
  - Mobilier : les lignes `mandatory: true` de `INVENTORY_STRUCTURE`, qui forment la liste du décret 2015-981. Les libellés propres au bien actuel sont rendus génériques, par exemple « Chambre 1 » → « Chambre » ; les doublons de chambre 2 sont retirés.

- [ ] **Step 1: Write the failing tests** in `tests/property-model.test.ts` :
  - `STARTER_STRUCTURE` : aucune pièce `parking` ni de titre contenant `{parking}` ; les clés de pièce sont uniques ; toutes les lignes de mobilier sont `mandatory: true` ;
  - `inventoryStructureFor({ inventoryTemplate: null })` renvoie `STARTER_STRUCTURE` ;
  - `inventoryStructureFor(p, { label: "Chambre A", rooms: [{ key: "ch-a", title: "Chambre A", elements: ["Sol"] }] })` : `rooms[0].key === "ch-a"`, et les autres pièces sont celles du modèle ;
  - migration (avec la fixture `private/migration-fixture.sql` absente en CI → test sauté si absente, comme l'étape 1) : après migration, le bien de `acc_legacy` a `owner.ownerName === lease.conditions.ownerName`, `owner.iban === lease.ownerFields.iban`, `description.address === lease.conditions.address`, `inventoryTemplate` égal à `Inventory.structure`, et les lignes `Lease`/`Signature` sont identiques octet pour octet (comparer `to_jsonb` avant/après).
- [ ] **Step 2: Run** `npx vitest run tests/property-model.test.ts`. Expected: FAIL, `STARTER_STRUCTURE` et `inventoryStructureFor` n'existent pas encore.
- [ ] **Step 3: Écrire le schéma et la migration SQL.** Il faut d'abord les `ALTER TABLE … ADD COLUMN`. Ensuite, un seul `UPDATE "Property"` pour le bien de `acc_legacy`, **seulement si** ses champs `owner` valent `'{}'`, ce qui rend la migration rejouable. Ce `UPDATE` remplit :
  - `owner`, depuis `conditions` (`ownerName`, `ownerBirth`, `ownerCity`) et `ownerFields` (`ownerStreet`, `ownerEmail`, `ownerPhone`, `iban`) ;
  - `description`, depuis les clés « logement » de `conditions` ;
  - `inventoryTemplate`, depuis `Inventory.structure` du bail.
  
  Utiliser `jsonb_build_object` et `->>`. Ne mettre aucun `UPDATE` sur une autre table, et ne pas toucher à `LeaseTenant.fullName` du bail repris : le nom reste lu dans `conditions.tenantName`.
- [ ] **Step 4: Implémenter `src/lib/property.ts` et `STARTER_STRUCTURE`.** Mettre à jour `scripts/seed.ts` pour qu'il remplisse `owner` et `description` du bien créé, de la même façon que la migration. Ajouter à `scripts/verify-tenancy.ts` deux invariants : « le bien repris a `owner.ownerName` non vide » et « `Signature` sans `userId` = nombre de signatures avant ».
- [ ] **Step 5: Run** `npx prisma migrate dev --name properties_details --create-only` (contrôle uniquement), puis `npx vitest run`. Expected: tous les tests passent.
- [ ] **Step 6: Commit** `feat(biens): identité, description et modèle d'EDL par bien (migration de reprise)`.

---

### Task 2: Bail explicite dans chaque appel

**Files:**
- Modify: `src/lib/lease/store.ts`, `src/lib/inventory/store.ts`
- Create: `src/lib/lease-param.ts` (serveur) et `src/components/useLeaseId.ts` (client)
- Modify: toutes les routes listées par `grep -rn "getLease(user)\|getInventory(user)" src/app/api`, `src/app/api/lease/route.ts`
- Modify: pages `src/app/admin/page.tsx`, `src/app/bail/page.tsx`, `src/app/edl/page.tsx`, `src/app/etat-des-lieux/page.tsx`, `src/app/quittances/page.tsx`, `src/components/ReceiptsPanel.tsx`, `src/components/edl/*.ts(x)`, `src/components/AppShell.tsx` (liens de navigation)
- Modify: `src/app/biens/page.tsx` (« Ouvrir » → `/admin?bail=<id>`)
- Create: `src/app/api/me/leases/route.ts`
- Modify: `src/app/api/dev-files/route.ts` (une annexe à `propertyId` null n'est plus lisible)
- Test: `tests/lease-param.test.ts`, mise à jour de `tests/dev-files.test.ts`

**Interfaces:**
- Produces :
  - `leaseIdFrom(req: Request): string | undefined` : lit `?lease=`, et renvoie `undefined` si le paramètre est absent ou vide.
  - Chaque route appelle `getLease(user, leaseIdFrom(req))` ou `getInventory(user, leaseIdFrom(req))`. Le comportement existant reste : sans id et avec un seul bail, c'est ce bail ; avec plusieurs baux, **409 « Plusieurs baux : précisez lequel »**.
  - Côté client, `useLeaseId(): string | null` lit `bail` dans `window.location.search`. `withLease(url: string, leaseId: string | null): string` ajoute `lease=<id>` (avec `?` ou `&`).
  - `GET /api/me/leases` renvoie `{ leases: { id, label, address, status: "BROUILLON" | "SIGNE" }[] }` pour le bailleur (baux de ses comptes) comme pour le locataire (ses baux). C'est la liste de `leaseIdsOf`.
- Les pages qui reçoivent un 409 affichent un choix de bail : une liste de `GET /api/me/leases` dont chaque lien ajoute `?bail=<id>`. Le composant `LeaseChooser` est dans `src/components/LeaseChooser.tsx`.
- La navigation de `AppShell` conserve le paramètre `bail` en cours.

- [ ] **Step 1: Write the failing tests** in `tests/lease-param.test.ts` (style `tests/access.test.ts`, avec `makeAccount`/`as`). Un même compte a deux baux A et B :
  - `GET /api/lease` sans `lease` → 409 ;
  - `GET /api/lease?lease=A` → 200, avec les conditions de A ;
  - `PATCH /api/lease/fields?lease=A` modifie A et ne touche pas B (relire B en base) ;
  - `GET /api/inventory?lease=<bail d'un autre compte>` → 404 ;
  - `GET /api/me/leases` renvoie A et B, pas ceux de l'autre compte ;
  - un locataire qui n'a qu'un bail : `GET /api/lease` sans paramètre → 200 ;
  - `dev-files` : une annexe à `propertyId` null → 404.
- [ ] **Step 2: Run** `npx vitest run tests/lease-param.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implémenter.** Faire passer le paramètre dans toutes les routes et toutes les pages. Les liens de téléchargement (`/api/lease/download`, `/api/inventory/download`, etc.) reçoivent eux aussi `withLease`.
- [ ] **Step 4: Run** `npx vitest run`, puis `npx tsc --noEmit` et `npx next lint`. Expected: tout passe.
- [ ] **Step 5: Commit** `feat(baux): bail explicite dans l'URL et les appels, choix du bail`.

---

### Task 3: Créer et modifier des biens et des chambres

**Files:**
- Modify: `src/app/api/properties/route.ts` (ajouter `POST`)
- Create: `src/app/api/properties/[id]/route.ts` (`GET`, `PATCH`) et `src/app/api/properties/[id]/units/route.ts` (`POST`, `PATCH`, `DELETE`)
- Create: `src/lib/property-store.ts`
- Create: `src/app/biens/nouveau/page.tsx`, `src/app/biens/[id]/page.tsx`
- Modify: `src/app/biens/page.tsx` (bouton « Ajouter un bien », lien vers la fiche)
- Test: `tests/properties.test.ts` (compléter)

**Interfaces:**
- Produces :
  - `getProperty(actor: Actor, id: string): Promise<Property & { units: Unit[] }>` : bien d'un compte dont l'acteur est membre, sinon 404. Réservé à `OWNER`.
  - `POST /api/properties { label, address, rentalMode, defaultLeaseType }` → `{ id }`. Le bien est créé dans le **premier compte** de l'acteur (`accountIdsOf(user.id)[0]`), et `description.address` est initialisé avec `address`. Erreurs : `label` vide → 422 ; `rentalMode` hors `ENTIER|CHAMBRES` → 422.
  - `PATCH /api/properties/[id] { label?, address?, owner?: Partial<PropertyOwner>, description?: Partial<Record<DescriptionKey,string>> }` : chaque valeur est une chaîne d'au plus 500 caractères, et une clé inconnue renvoie 422. Changer `rentalMode` n'est possible que si le bien n'a **aucun bail** (sinon 409 « Le bien a déjà des baux »).
  - Chambres : `POST …/units { label }` → `{ id }`. `PATCH …/units { id, label?, description? }`. `DELETE …/units { id }` : 409 si la chambre a un bail. Le mode `ENTIER` refuse la création de chambres (409).
  - `GET /api/properties/[id]` → `{ id, label, address, rentalMode, defaultLeaseType, owner, description, units: {id,label,description,rooms}[], leases: {id, unitId, status, tenantNames}[] }`.
- Pages :
  - `/biens/nouveau` : un formulaire nom, adresse, mode (radio « Loué en entier » / « Loué par chambres »), type de bail par défaut. Après création, redirection vers `/biens/<id>`.
  - `/biens/[id]` : des cartes « Bailleur » (identité, IBAN), « Logement » (champs de description, avec les libellés existants de `admin/page.tsx` `LABELS`, à déplacer dans `src/lib/lease/labels.ts` et à réutiliser), « Chambres » (mode CHAMBRES), « Baux ». Chaque champ s'enregistre quand il perd le focus.

- [ ] **Step 1: Write the failing tests** (ajouter à `tests/properties.test.ts`) :
  - `POST` crée le bien dans le compte de l'acteur, puis `GET /api/properties` le liste ;
  - le bailleur B reçoit 404 sur `GET`/`PATCH /api/properties/<bien de A>` ;
  - `PATCH` avec `owner.iban` met à jour `owner.iban`, et une clé inconnue → 422 ;
  - `PATCH { rentalMode: "CHAMBRES" }` sur un bien qui a un bail → 409 ;
  - `POST …/units` sur un bien `ENTIER` → 409 ; sur un bien `CHAMBRES` → 200 ;
  - `DELETE …/units` d'une chambre qui a un bail → 409 ;
  - un locataire → 403 sur `POST /api/properties`.
- [ ] **Step 2: Run** `npx vitest run tests/properties.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implémenter** `property-store.ts`, les routes et les deux pages.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit`. Expected: tout passe.
- [ ] **Step 5: Commit** `feat(biens): création et fiche d'un bien, chambres`.

---

### Task 4: Structure d'état des lieux et annexes par bien

**Files:**
- Create: `src/app/api/properties/[id]/inventory-template/route.ts` (`PUT`)
- Create: `src/app/api/properties/[id]/annexes/route.ts` (`GET`, `POST` multipart, `DELETE`), `src/app/api/annexes/[id]/download/route.ts`
- Create: `src/components/InventoryTemplateEditor.tsx`
- Modify: `src/app/biens/[id]/page.tsx` (cartes « État des lieux » et « Annexes »), `src/lib/inventory/template.ts` (`checkStructure`)
- Test: `tests/property-docs.test.ts`

**Interfaces:**
- Consumes : `getProperty` (Task 3), `STARTER_STRUCTURE`, `inventoryStructureFor` (Task 1).
- Produces :
  - `checkStructure(s: unknown): InventoryStructure`, qui renvoie 422 avec un message si la structure est invalide. Règles :
    - entre 1 et 30 pièces, chacune avec entre 1 et 40 éléments ;
    - clés `^[a-z0-9-]{1,30}$` uniques ;
    - titres et libellés non vides et d'au plus 120 caractères ;
    - au plus 20 compteurs et 20 clés ;
    - au plus 120 lignes de mobilier, avec des clés uniques.
  - `PUT …/inventory-template { structure }` enregistre `Property.inventoryTemplate`. `PUT …/inventory-template { unitId, rooms }` enregistre `Unit.rooms` (mêmes règles pour les pièces). Ni l'un ni l'autre ne modifie un `Inventory` existant : seuls les baux créés ensuite reprennent la nouvelle structure.
  - Annexes :
    - `POST` multipart `file` (PDF, `%PDF-` en tête, ≤ 10 Mo, sinon 422) + `title` → stockée en `accountKey(accountId, "properties/<id>/annexes/<cuid>.pdf")`, `position` = max + 1 ;
    - `DELETE { id }` → supprime la ligne `Annex`, mais pas l'objet R2, qu'un bail déjà signé a intégré à son PDF ;
    - `GET` liste `{ id, title, position }` ;
    - `GET /api/annexes/[id]/download` : réservé au bailleur du compte, sinon 404.
- Éditeur : une carte par pièce, avec un titre modifiable, des éléments dans un `textarea` (un par ligne), les boutons « Ajouter une pièce » et « Supprimer » et des flèches haut/bas. Les compteurs, les clés et le mobilier ont le même principe. Le mobilier se saisit en lignes « pièce ; libellé » et toutes ses lignes sont `mandatory: true`. Un bouton « Enregistrer ». La clé d'une nouvelle pièce est un slug du titre, rendu unique par suffixe.

- [ ] **Step 1: Write the failing tests** in `tests/property-docs.test.ts` :
  - `checkStructure` refuse des clés de pièce en double, une pièce sans élément et 31 pièces ;
  - `PUT` d'une structure valide l'enregistre, et un `Inventory` existant du bien reste inchangé ;
  - le bailleur B → 404 sur `PUT` et sur l'upload d'une annexe d'un bien de A ;
  - un upload qui n'est pas un PDF → 422 ;
  - l'upload d'un PDF stocke une clé commençant par `accounts/<accountId>/properties/` (avec un faux `putObject` via `Deps`, comme dans `tests/receipts.test.ts`) ;
  - `DELETE` d'une annexe → le bail créé ensuite n'en hérite plus (`finalizeLease` sur ce bail n'appelle pas `getObject` pour sa clé).
- [ ] **Step 2: Run** `npx vitest run tests/property-docs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implémenter.**
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit`. Expected: tout passe.
- [ ] **Step 5: Commit** `feat(biens): structure d'état des lieux et annexes par bien`.

---

### Task 5: Créer un bail et y inviter des locataires

**Files:**
- Create: `src/app/api/properties/[id]/leases/route.ts` (`POST`)
- Create: `src/app/api/lease/tenants/route.ts` (`GET`, `POST`, `DELETE`) et `src/app/api/lease/tenants/reset/route.ts` (`POST`)
- Modify: `src/lib/auth.ts` (remplacer `createTenantAccess`), `src/lib/lease/store.ts`, `src/lib/onboarding.ts`
- Delete: `src/app/api/tenant-access/route.ts`. Sa fonction passe à `lease/tenants/reset`.
- Modify: `src/app/admin/page.tsx` (carte « Locataires »), `src/app/biens/[id]/page.tsx` (bouton « Nouveau bail », avec le choix de la chambre en mode CHAMBRES)
- Test: `tests/lease-tenants.test.ts`; mettre à jour `tests/auth.test.ts`, `tests/onboarding.test.ts`, `tests/inventory-finalize.test.ts`

**Interfaces:**
- Consumes : `inventoryStructureFor`, `Property.owner/description` (Task 1), `getProperty` (Task 3), `leaseIdFrom` (Task 2).
- Produces :
  - `POST /api/properties/[id]/leases { unitId? }` → `{ id }`.
    - Mode CHAMBRES : `unitId` est obligatoire et la chambre doit appartenir au bien (sinon 422). Mode ENTIER : pas de `unitId`.
    - Le bail est créé avec :
      - `type` = `defaultLeaseType` ;
      - `conditions` = `{ ...description, ownerName, ownerBirth, ownerCity, tenantName: "", rent: "", rentWords: "", charges: "", total: "", deposit: "", depositWords: "", irlQuarter: "", irlValue: "", irlPublished: "", tenantAddressInPlace: description.address }` ;
      - `ownerFields` = `{ ownerStreet, ownerEmail, ownerPhone, iban }`, repris de `Property.owner`.
    - En mode CHAMBRES, `dwellingSummary` est préfixé de « <label de la chambre> — ».
    - Un `Inventory` est créé avec `structure = inventoryStructureFor(property, unit)` et `values = { "ident.type": "Entrée" }`.
  - `type TenantParty = { userId: string | null; name: string; fields: Record<string,string>; position: number }`.
  - `LeaseView` gagne `tenants: TenantParty[]`, trié par `position`. Règle de reprise : si `Lease.tenantFields` n'est pas vide (cas du bail existant), `tenants` contient une seule entrée, avec `name = conditions.tenantName`, `fields = Lease.tenantFields` et `userId` = le seul `LeaseTenant`. Sinon, une entrée par `LeaseTenant`, avec `name = fullName` et `fields = LeaseTenant.fields`.
  - `inviteTenant(lease: LeaseView, input: { fullName: string; email: string }): Promise<{ userId: string; username: string | null; password: string | null; existing: boolean }>`.
    - Refus :
      - bail signé → 409 ;
      - mode CHAMBRES avec déjà un locataire → 409 « Une chambre se loue à un seul locataire » ;
      - `fullName` vide ou `email` invalide → 422 ;
      - email déjà locataire de ce bail → 409.
    - Si un utilisateur `TENANT` actif existe avec cet email **vérifié**, il est rattaché (`existing: true`, sans identifiant ni mot de passe), et la réponse ne dit rien de ses autres baux.
    - Sinon, un `User` est créé : `username` `locataire-XXXX` unique (on retire au tirage en cas de collision), un mot de passe de 12 caractères (alphabet actuel), `mustChangePassword: true` et `email` pré-rempli **non vérifié**.
    - Dans les deux cas : `LeaseTenant { fullName, position: max+1, fields: { tenantEmail: email } }`, puis `conditions.tenantName` est recalculé (noms dans l'ordre, joints par « et »), et les signatures du bail sont effacées.
    - **Aucun locataire existant n'est supprimé.**
  - `removeTenant(lease, userId)` : refusé si le bail est signé (409). Supprime le `LeaseTenant`, puis le `User` seulement s'il n'a aucun autre rattachement ; recalcule `tenantName` et efface les signatures.
  - `resetTenantPassword(lease, userId)` → `{ username, password }`. Refusé si le bail est signé (409) ou si l'utilisateur n'est pas locataire de ce bail (404). Ne supprime rien.
  - Routes :
    - `GET /api/lease/tenants?lease=` → `{ tenants: { userId, name, email, emailVerified, ownPassword }[] }`, réservé au bailleur ;
    - `POST` → `inviteTenant` ;
    - `DELETE { userId }` → `removeTenant` ;
    - `POST /reset { userId }` → `resetTenantPassword`.
  - `verifyEmailCode` (onboarding) écrit l'email vérifié dans le `LeaseTenant.fields.tenantEmail` du locataire pour les nouveaux baux, et dans `Lease.tenantFields` uniquement pour un bail en mode reprise non signé (le comportement actuel).
- Le tableau de bord (`/admin?bail=`) remplace « Créer l'accès locataire » par une carte « Locataires ». Elle contient la liste, l'état du compte (email vérifié, mot de passe choisi) et, avant signature, les actions « Inviter » (nom + email, puis affichage unique de l'identifiant et du mot de passe à transmettre), « Nouveau mot de passe » et « Retirer ».

- [ ] **Step 1: Write the failing tests** in `tests/lease-tenants.test.ts` :
  - `POST /api/properties/<ENTIER>/leases` crée le bail, avec `ownerFields.iban` = l'IBAN du bien et un `Inventory` dont la structure est celle du bien ;
  - un bien CHAMBRES sans `unitId` → 422 ; avec la chambre d'un autre bien → 422 ;
  - inviter deux locataires sur un bail ENTIER → deux `LeaseTenant`, le premier `User` toujours présent, `conditions.tenantName === "Alice Martin et Bob Durand"` ;
  - inviter un deuxième locataire sur un bail CHAMBRES → 409 ;
  - inviter alors qu'une signature OWNER existe → la signature est supprimée ;
  - inviter l'email vérifié d'un locataire d'un autre compte → `existing: true`, son `passwordHash` est inchangé, et `GET /api/me/leases` en tant que lui renvoie ses deux baux ;
  - `removeTenant` sur un bail signé → 409 ;
  - le bailleur B → 404 sur `POST /api/lease/tenants?lease=<bail de A>` ;
  - bail repris (`tenantFields` non vide) : `tenants.length === 1`, et `tenants[0].fields` égale `tenantFields`.
- [ ] **Step 2: Run** `npx vitest run tests/lease-tenants.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implémenter.** Mettre à jour les trois tests existants qui utilisent `createTenantAccess` : ils passent à `inviteTenant`, puis `resetTenantPassword` si le mot de passe est requis.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit`. Expected: tout passe.
- [ ] **Step 5: Commit** `feat(baux): créer un bail depuis un bien, inviter plusieurs locataires`.

---

### Task 6: Colocation — champs, signatures, PDF, quittances

**Files:**
- Modify: `src/lib/signing.ts`, `src/lib/lease/template.ts`, `src/lib/lease/ready.ts`, `src/lib/lease/finalize.ts`, `src/lib/inventory/ready.ts`, `src/lib/inventory/finalize.ts`, `src/lib/auth.ts` (`partiesInitials`, `verifyTenantPassword`)
- Modify: `src/app/api/lease/route.ts`, `src/app/api/lease/fields/route.ts`, `src/app/api/lease/sign/route.ts`, `src/app/api/inventory/sign/route.ts`, `src/app/api/inventory/tenant-sign/route.ts`, `src/app/api/inventory/remind/route.ts`, `src/app/api/lease/conditions/route.ts`
- Modify: `src/lib/receipt/issue.ts`, `src/lib/receipt/pdf.tsx`
- Modify: `src/app/bail/page.tsx`, `src/app/admin/page.tsx`
- Test: `tests/colocation.test.ts`

**Interfaces:**
- Consumes : `LeaseView.tenants`, `TenantParty` (Task 5).
- Produces :
  - `recordSignature` : `SignInput` gagne `userId?: string`.
    - Pour `role: "TENANT"`, la signature remplacée est celle de **ce** `userId` (clé `docType, docId, phase, role, userId`). Le verrou consultatif inclut `userId`.
    - Pour `OWNER`, on garde le comportement actuel.
  - `allSigned(docType, docId, tenantIds: string[], phase?)` : `true` s'il y a une signature OWNER et, pour chaque `tenantId`, une signature TENANT de ce `userId`. Cas du bail repris (une seule entrée dans `tenants`) : une signature TENANT dont `userId` est null compte pour ce locataire. `bothSigned` est retiré, et ses appelants passent à `allSigned`.
  - `partiesInitials(lease)` → `{ OWNER: string | null; TENANTS: (string | null)[] }`, dans l'ordre de `lease.tenants`. La finalisation attend les initiales de **tous** les colocataires, et le PDF est tamponné avec `[OWNER, ...TENANTS]` (`stampInitials` accepte déjà un tableau).
  - `leaseSections(c, ownerFields, tenants: TenantParty[], opts: { solidarity: boolean })` remplace `leaseSections(c, f)`.
    - Partie « Parties » : le tableau existant pour le bailleur et le premier locataire, puis un tableau `["Rubrique", "Locataire N"]` par colocataire supplémentaire.
    - Si `tenants.length > 1`, la section « Colocation » contient : « Le présent bail est conclu avec plusieurs locataires (colocation à bail unique). » et, selon `solidarity`, « Les colocataires sont tenus solidairement et indivisiblement au paiement du loyer et des charges, dans les limites prévues par l'article 8-1 de la loi n° 89-462. » ou « Les colocataires ne sont pas tenus solidairement. »
    - **Le rendu d'un bail à un seul locataire reste identique octet pour octet** au rendu actuel : test de non-régression sur `leaseSections`.
  - `missingFields(role, …)` : pour TENANT, ce sont les champs manquants **du locataire connecté**. Le bailleur voit pour chaque locataire la liste de ses manques : `missing.TENANTS: { name, fields: string[] }[]` dans `GET /api/lease`.
  - `PATCH /api/lease/fields` : un locataire écrit dans son `LeaseTenant.fields`, ou dans `Lease.tenantFields` pour un bail en mode reprise. `PATCH /api/lease/conditions { solidarity: boolean }` modifie `Lease.solidarity` (et efface les signatures).
  - Le contenu signé (`leaseContent`) inclut `tenants` (nom + champs) et `solidarity`. Pour le bail repris, `leaseContent` garde exactement sa forme actuelle `{ conditions, ownerFields, tenantFields }`.
  - Emails du bail et de l'état des lieux : à chaque locataire (email vérifié, sinon `fields.tenantEmail`).
  - Quittance : `tenantName` est la liste des noms (« A et B »), et l'email part à chaque locataire. `emailedTo` contient les adresses jointes par « , ».
  - `GET /api/lease` : `signatures` porte `userId`, et `tenantAccount` est remplacé par `tenants` (même forme que `GET /api/lease/tenants`). La page `/bail` affiche « Signatures : n / (1 + nombre de locataires) ».

- [ ] **Step 1: Write the failing tests** in `tests/colocation.test.ts` (bail ENTIER avec deux locataires invités via `inviteTenant`) :
  - chaque locataire remplit ses champs, et ceux de l'un ne changent pas ceux de l'autre ;
  - après les signatures du bailleur et du locataire 1, `lockedAt` est null ; après celle du locataire 2 et les initiales de tous, le bail est verrouillé et `stampInitials` reçoit 3 images ;
  - un locataire qui re-signe remplace sa seule signature (3 signatures en tout, pas 4) ;
  - `leaseSections` avec deux locataires contient « Locataire 2 » et le texte de solidarité quand `solidarity` est vrai ;
  - non-régression : `leaseSections` du bail repris (fixture actuelle de `tests/templates.test.ts`) donne le même JSON qu'avant ;
  - quittance d'un bail à deux locataires : le PDF contient « A et B », et `emailedTo` contient les deux adresses ;
  - état des lieux : finalisé seulement après la signature des deux locataires ;
  - bail repris : `allSigned` est vrai avec la signature TENANT existante à `userId` null.
- [ ] **Step 2: Run** `npx vitest run tests/colocation.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implémenter.**
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit && npx next lint`. Expected: tout passe, y compris les tests existants du bail, de l'état des lieux et des quittances.
- [ ] **Step 5: Commit** `feat(baux): colocation à bail unique (champs, signatures, PDF, quittances)`.

---

### Task 7: Répétition sur la copie de prod et parcours complet

Le contrôleur fait cette tâche lui-même, sans sous-agent d'implémentation.

- [ ] **Step 1:** `scripts/migration-rehearsal.sh` sur une copie fraîche de la base de prod (dump avec le client pg18, puis restauration dans un conteneur `postgres:18` temporaire), puis `verify-tenancy --expect`. Expected : mêmes nombres de lignes qu'avant, et bien repris rempli.
- [ ] **Step 2:** Sur la copie, lancer l'app (`npm run dev` sur le port 3100) et vérifier :
  - le bailleur voit son bien et son bail signé, avec les PDF anciens téléchargeables ;
  - le locataire actuel se connecte et voit son bail **sans** paramètre ;
  - on crée un second bien CHAMBRES avec une chambre et un bail, on y invite un locataire, puis on remplit, signe et télécharge le PDF ;
  - un bien ENTIER avec deux colocataires suit le même parcours.
- [ ] **Step 3:** Nettoyer la copie et le conteneur, puis **attendre le « go » du porteur du projet** avant de déployer (sauvegarde, `git push`, `railway up --detach --service web`).
