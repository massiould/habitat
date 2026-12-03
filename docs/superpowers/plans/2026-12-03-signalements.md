# Signalements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Le locataire signale un problème (avec photos), le bailleur est prévenu par email et le voit dans « Mes biens », et chaque signalement a un fil de messages entre les deux.

**Architecture:** Trois tables additives (`Issue`, `IssueMessage`, `IssuePhoto`). L'accès passe toujours par `leaseIdsOf(actor)` / `getLease(actor, id)` (isolation existante). Photos envoyées en multipart au serveur, stockées via `putObject` sous `accountKey(accountId, "issues/<issueId>/<cuid>.jpg")`, lues via une route qui vérifie l'accès puis redirige vers `presignGet`. Emails via `sendMail` + `renderEmail`, limités à un par heure, par signalement et par côté.

**Tech Stack:** Next.js 15 App Router, Prisma 6 / PostgreSQL, vitest (base `habitat_test`), R2 (`src/lib/r2.ts`), Mailjet (`src/lib/mail.ts`).

**Spec:** `docs/superpowers/specs/2026-12-03-signalements-design.md`

## Global Constraints

- Migration **uniquement additive** : aucune table ni colonne existante modifiée ou supprimée ; `scripts/verify-tenancy.ts --expect` doit rester vert sur une copie de prod.
- Aucune donnée personnelle ni secret dans git (dépôt public).
- Interface et messages en français, cohérents avec l'existant (AppShell, `card`, `btn-primary`, `badge`, `notice`), mobile d'abord.
- Une ressource d'un autre compte ou d'un autre bail répond **404** (pas 403), y compris les photos.
- Seul un `TENANT` crée un signalement ; seul un `OWNER` change le statut ; les deux écrivent des messages.
- Limites : titre 1–120 caractères, description 1–4000, message 1–4000 (ou vide si photo jointe), 5 photos max à la création, 1 photo max par message, 8 Mo max par photo, types acceptés `image/jpeg`, `image/png`, `image/webp`.
- Un échec d'envoi d'email ne fait jamais échouer la requête (journalisé avec `console.error`).

## Review Focus

- Un colocataire voit et répond au signalement créé par l'autre ; un locataire d'un autre bail du même bailleur ne le voit pas (404).
- Un bailleur à plusieurs baux ouvre `/signalements` sans `?bail` : il voit tout, pas de 409.
- Rafale de 10 messages en une minute → un seul email à l'autre côté.
- Photo trop lourde ou d'un type non image → 422 avec un message clair, rien d'écrit en base ni en stockage.
- Un locataire désactivé (`active=false`) ou dont le bail n'est pas signé (`lockedAt` null) ne peut pas créer de signalement (409 « Le bail n'est pas encore signé » pour le second).

---

### Task 1: Modèle, logique et API des signalements

**Files:**
- Modify: `prisma/schema.prisma` ; Create: `prisma/migrations/20261203120000_issues/migration.sql` (générée par `prisma migrate dev --create-only`, relue : uniquement des `CREATE`)
- Modify: `tests/helpers.ts` (ajouter `"Issue","IssueMessage","IssuePhoto"` au TRUNCATE)
- Create: `src/lib/issues.ts`, `src/lib/issue-mail.ts`
- Create: `src/app/api/issues/route.ts`, `src/app/api/issues/[id]/route.ts`, `src/app/api/issues/[id]/messages/route.ts`, `src/app/api/issues/photos/[id]/route.ts`
- Modify: `src/app/api/properties/route.ts` (champ `openIssues` par bien)
- Test: `tests/issues.test.ts`

**Interfaces — Produces:**

Schéma :
```prisma
enum IssueStatus { OUVERT EN_COURS RESOLU }
enum IssueCategory { FUITE CHAUFFAGE ELECTROMENAGER ELECTRICITE SERRURE AUTRE }

model Issue {
  id           String        @id @default(cuid())
  leaseId      String
  lease        Lease         @relation(fields: [leaseId], references: [id])
  authorId     String
  category     IssueCategory
  title        String
  description  String
  status       IssueStatus   @default(OUVERT)
  createdAt    DateTime      @default(now())
  /// date du dernier message (ou de la création) : tri et « non lu »
  lastActivityAt DateTime    @default(now())
  ownerSeenAt  DateTime?
  tenantSeenAt DateTime?
  ownerMailedAt  DateTime?
  tenantMailedAt DateTime?
  messages     IssueMessage[]
  photos       IssuePhoto[]
  @@index([leaseId])
}
model IssueMessage {
  id        String   @id @default(cuid())
  issueId   String
  issue     Issue    @relation(fields: [issueId], references: [id])
  /// null = message système (changement de statut)
  authorId  String?
  authorRole Role?
  body      String
  createdAt DateTime @default(now())
  photos    IssuePhoto[]
  @@index([issueId, createdAt])
}
model IssuePhoto {
  id        String   @id @default(cuid())
  issueId   String
  issue     Issue    @relation(fields: [issueId], references: [id])
  /// null = photo jointe au signalement lui-même
  messageId String?
  message   IssueMessage? @relation(fields: [messageId], references: [id])
  r2Key     String   @unique
  createdAt DateTime @default(now())
}
```
(+ `issues Issue[]` sur `Lease`.)

`src/lib/issues.ts` :
- `ISSUE_CATEGORIES: Record<IssueCategory, string>` — `FUITE: "Fuite d'eau"`, `CHAUFFAGE: "Chauffage / eau chaude"`, `ELECTROMENAGER: "Électroménager"`, `ELECTRICITE: "Électricité"`, `SERRURE: "Serrure / porte / fenêtre"`, `AUTRE: "Autre"`.
- `ISSUE_STATUS: Record<IssueStatus, string>` — `"Ouvert"`, `"En cours"`, `"Résolu"`.
- `type UploadedImage = { bytes: Uint8Array; contentType: string }`
- `readImages(form: FormData, field: string, max: number): Promise<UploadedImage[]>` — 422 si plus de `max`, type non accepté ou > 8 Mo.
- `type IssueDeps = { putObject; sendMail; now: () => Date }` et `realIssueDeps`.
- `createIssue(actor: User, leaseId: string | undefined, input: { category: unknown; title: unknown; description: unknown; photos: UploadedImage[] }, deps?: IssueDeps): Promise<{ id: string }>` — `getLease(actor, leaseId)` ; 409 « Le bail n'est pas encore signé » si `!lease.lockedAt` ; validation (422) ; stocke les photos puis crée l'Issue et les IssuePhoto ; `tenantSeenAt = now` ; envoie l'email « nouveau signalement » aux bailleurs (`leaseOwners`) et fixe `ownerMailedAt`.
- `issueFor(actor: Actor, id: string): Promise<Issue & { lease: ... }>` — 404 « Signalement introuvable » si `issue.leaseId ∉ leaseIdsOf(actor)`.
- `listIssues(actor: Actor, leaseId?: string)` — bailleur sans `leaseId` : tous ses baux ; sinon le bail via `getLease`. Chaque élément : `{ id, leaseId, propertyLabel, unitLabel, tenantNames, category, title, status, createdAt, lastActivityAt, unread }` où `unread = lastActivityAt > (ownerSeenAt|tenantSeenAt selon le rôle)` ; tri : non résolus d'abord, puis `lastActivityAt` décroissant.
- `issueDetail(actor, id)` — signalement + photos (ids) + messages (`{ id, authorRole, authorName, body, createdAt, photoIds, mine }`, ordre chronologique) ; met à jour `ownerSeenAt` ou `tenantSeenAt`.
- `postMessage(actor, id, input: { body: unknown; photo?: UploadedImage }, deps?)` — 422 si corps vide sans photo ; crée le message, met `lastActivityAt`, marque vu pour l'auteur ; email à l'autre côté si son `*MailedAt` est nul ou date de plus d'une heure (puis le met à jour).
- `setStatus(actor, id, status: unknown)` — OWNER seulement (403 sinon), 422 si statut inconnu ; ajoute un message système `Statut : <libellé>` ; pas d'email.
- `openIssueCounts(propertyIds: string[]): Promise<Record<string, number>>` — signalements non `RESOLU` par bien.

`src/lib/issue-mail.ts` : `newIssueMail(...)` et `newMessageMail(...)` → `{ subject, text, html }` via `renderEmail`, bouton vers `${APP_URL}/signalements/<id>?bail=<leaseId>` (pas de bouton si `APP_URL` absent). Sujets : `Nouveau signalement : <titre>` et `Nouveau message : <titre>`. Le corps cite le bien (libellé + adresse) et, pour un message, son début (200 caractères max).

API (toutes avec `route(...)`, bail via `leaseIdFrom(req)`) :
- `GET /api/issues` (OWNER, TENANT) → `{ issues }` ; `POST /api/issues` (TENANT, `multipart/form-data` : `category`, `title`, `description`, `photos` ×≤5) → 201 `{ id }`.
- `GET /api/issues/[id]` → détail ; `PATCH /api/issues/[id]` (OWNER, JSON `{ status }`) → `{ ok: true }`.
- `POST /api/issues/[id]/messages` (OWNER, TENANT, multipart : `body`, `photo` ×≤1) → 201 `{ id }`.
- `GET /api/issues/photos/[id]` → 302 vers `presignGet(r2Key, 900)` après `issueFor`, 404 sinon.
- `GET /api/properties` : chaque bien gagne `openIssues: number`.

- [ ] **Step 1: Schéma + migration** — modifier le schéma, `npx prisma migrate dev --create-only --name issues`, renommer le dossier en `20261203120000_issues`, vérifier que le SQL ne contient que des `CREATE TYPE`, `CREATE TABLE`, `CREATE INDEX`, `ALTER TABLE ... ADD CONSTRAINT` sur les nouvelles tables. Appliquer sur la base de test.
- [ ] **Step 2: Tests qui échouent** dans `tests/issues.test.ts` (fixtures `makeAccount`, `linkTenant`, `as` ; deps factices pour `putObject`/`sendMail`/`now`) :
  - `le locataire crée un signalement avec 2 photos ; le bailleur reçoit un email` — 1 Issue, 2 IssuePhoto, clés préfixées `accounts/<accountId>/issues/<issueId>/`, 1 mail aux bailleurs dont le sujet contient le titre.
  - `le bailleur ne peut pas créer de signalement` → 403.
  - `bail non signé → 409`.
  - `6 photos, photo de 9 Mo ou type text/plain → 422 et rien n'est écrit` (0 Issue, `putObject` non appelé).
  - `isolation` : bailleur et locataire d'un autre compte → 404 sur détail, message, photo, PATCH ; locataire d'un autre bail du même compte → 404.
  - `colocation` : le second locataire du bail voit le signalement dans `GET /api/issues` et peut répondre.
  - `bailleur à plusieurs baux : GET /api/issues sans paramètre → 200 avec les signalements de tous ses biens`.
  - `limitation des emails` : 10 messages du locataire à `now` constant → 1 email au bailleur ; à `now + 61 min` → un 2e.
  - `statut` : le bailleur passe EN_COURS → message système « Statut : En cours » ; le locataire → 403 ; statut inconnu → 422.
  - `non lu` : après un message du locataire, `unread` est vrai pour le bailleur, faux après `GET /api/issues/[id]`.
  - `openIssues` : `GET /api/properties` compte 1 puis 0 après RESOLU.
- [ ] **Step 3: Implémenter** `src/lib/issues.ts`, `src/lib/issue-mail.ts` et les routes.
- [ ] **Step 4: Vérifier** — `npx vitest run` : tout vert (anciens tests compris) ; `npx tsc --noEmit` sans erreur.
- [ ] **Step 5: Commit** — `feat(signalements): modèle, API, emails et isolation`.

### Task 2: Écrans

**Files:**
- Create: `src/app/signalements/page.tsx`, `src/app/signalements/[id]/page.tsx`, `src/components/compress-image.ts`
- Modify: `src/components/AppShell.tsx` (onglet `signalements` pour les deux rôles, icône triangle d'alerte), `src/app/biens/page.tsx`

**Interfaces — Consumes:** les routes de la Task 1. `useLeaseId` / `withLease` / `withBail` / `LeaseChooser` existants.

- [ ] **Step 1: `compressImage(file: File, maxSide = 1600, quality = 0.8): Promise<Blob>`** — canvas → JPEG ; si le navigateur ne sait pas décoder le fichier, renvoie le fichier tel quel (le serveur tranchera).
- [ ] **Step 2: `/signalements`** —
  - Locataire : bouton « Signaler un problème » qui déplie un formulaire (type en liste, titre, description, photos `accept="image/*"` `multiple` avec aperçu et retrait, 5 max) ; envoi en `FormData` vers `withLease("/api/issues", leaseId)` ; sur 409 « choix du bail », afficher `LeaseChooser` comme les autres pages ; message si le bail n'est pas signé. Liste des signalements du bail : titre, type, badge de statut (`badge-wait` Ouvert, `badge-info`/`badge-neutral` En cours, `badge-ok` Résolu), date, pastille « Nouveau message » si `unread`.
  - Bailleur : liste de tous ses signalements (sans paramètre), filtre « Ouverts / Tous », chaque ligne avec bien (+ chambre) et locataires.
- [ ] **Step 3: `/signalements/[id]`** — en-tête (titre, type, bien, statut, date), description, photos en vignettes cliquables (`/api/issues/photos/<id>`), fil de messages (bulles : les miens à droite, messages système centrés en gris), zone de saisie + bouton photo + « Envoyer » ; le bailleur a un sélecteur de statut. Rafraîchissement toutes les 15 s quand `document.visibilityState === "visible"`, et au retour sur l'onglet ; défilement en bas à l'arrivée d'un message.
- [ ] **Step 4: `/biens`** — si au moins un signalement ouvert : encadré `notice` « N signalement(s) ouvert(s) » avec lien vers `/signalements` ; badge `N signalement(s)` sur la carte du bien concerné.
- [ ] **Step 5: Vérifier** — `npx tsc --noEmit`, `npx next lint` si configuré, `npx next build` ; démarrer le serveur de dev avec la base de test seedée et `MAIL_LOG_ONLY=1`, parcourir : locataire crée un signalement avec photo → bailleur le voit sur `/biens` et `/signalements` → échange de messages des deux côtés → passage à Résolu.
- [ ] **Step 6: Commit** — `feat(signalements): écrans locataire et bailleur`.

### Task 3: Répétition sur une copie de prod (contrôleur)

- [ ] Sauvegarde fraîche de prod (pg18), restauration dans un conteneur postgres:18 temporaire, `verify-tenancy --snapshot`, `prisma migrate deploy`, `verify-tenancy --expect` : invariants OK, mêmes nombres de lignes.
- [ ] Sur la copie : connexion du locataire actuel (mot de passe de test posé sur la copie seulement), création d'un signalement avec photo, message, réponse du bailleur, statut Résolu ; le bail, l'état des lieux et les quittances existants s'ouvrent toujours.
- [ ] Nettoyer conteneur et fichiers temporaires ; attendre le « go » avant de déployer.
