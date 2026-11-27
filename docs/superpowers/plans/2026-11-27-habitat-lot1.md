# Habitat — Lot 1 (bail + état des lieux d'entrée) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship by 2026-11-28 morning a private site where the tenant fills and signs the lease online and the landlord runs the move-in inventory on a phone with per-room photos; both PDFs are emailed to both parties.

**Architecture:** One Next.js app (App Router, TypeScript) on Railway with Railway PostgreSQL (Prisma). Photos, annexes and generated PDFs live in a private Cloudflare R2 bucket, accessed only via short-lived presigned URLs. PDFs are rendered server-side with @react-pdf/renderer and annexes appended with pdf-lib; mail goes out through Gmail SMTP (nodemailer).

**Tech Stack:** Next.js 15, React 19, TypeScript, Tailwind CSS, Prisma + PostgreSQL, iron-session, bcryptjs, @aws-sdk/client-s3 + @aws-sdk/s3-request-presigner, @react-pdf/renderer, pdf-lib, signature_pad, browser-image-compression, nodemailer, vitest.

**Spec:** `docs/superpowers/specs/2026-11-27-habitat-design.md` (Lot 1 = §7.1; exit inventory and full local-first sync are out of scope).

## Global Constraints

- The GitHub repo is **public**: no names, addresses, amounts, IBAN, Visale number, annex PDFs or credentials in Git. Personal values come from `private/seed.json` (gitignored) or the UI; secrets from env vars.
- All UI and PDF text in French. Documents reproduce the content of the two source PDFs (contrat meublé, sections I–XII + signatures; état des lieux, sections 1–9) in a new clean layout.
- Lease sentence change: "Le visa certifié est annexé au présent bail." → "Le visa certifié a été remis au bailleur."
- Annex order appended to the lease PDF: 1. notice d'information, 2. DPE complet (pages 14–23 of the DDT), 3. état des risques (ERRIAL). No electrical diagnostic, no Visale contract.
- Bailleur shown on every document = the owner identity stored in the DB. If the signer's name differs, the inventory shows "représentée par <signerName>".
- Every signature records: role, signerName, mention ("Lu et approuvé" for the lease, "Certifié exact" for the inventory), PNG image, IP, user-agent, SHA-256 of the signed content, timestamp; listed on a "Certificat de signature" page at the end of each PDF.
- Any field change after a signature deletes that document's signatures.
- R2 bucket private; presigned URLs ≤ 15 min for app use, ≤ 7 days for email links.
- Photos compressed client-side to max 1600 px long side, JPEG quality 0.7.
- Email attachments: if total > 20 MB, send a 7-day presigned download link instead.
- Env vars: `DATABASE_URL`, `SESSION_SECRET` (≥32 chars), `OWNER_USERNAME`, `OWNER_PASSWORD`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `OWNER_EMAIL`.

## Review Focus

1. Network drops mid-upload on site → photo stays queued on the phone and is retried until it lands; the UI shows how many are pending and blocks signing until 0. (Task 9 test)
2. Page reload / phone locks during the inventory → all values are restored (server first, local draft for unsynced fields). (Task 8 test)
3. Tenant calls owner-only endpoints or edits owner fields → 403, nothing written. (Task 4 test)
4. A field is edited after one party signed → that signature is removed and the document is not locked. (Task 5 test)
5. iPhone HEIC / huge photos → converted to JPEG ≤ 1600 px before upload; the inventory PDF stays under 20 MB or falls back to a link. (Tasks 9 and 10 tests)

---

## File Structure

```
prisma/schema.prisma            data model
src/lib/db.ts                   Prisma client singleton
src/lib/auth.ts                 session, login, role guards
src/lib/r2.ts                   R2 client + presign helpers
src/lib/mail.ts                 Gmail sender
src/lib/signing.ts              hashing, signature recording, invalidation, lock check
src/lib/lease/template.ts       lease sections + field definitions (who fills what)
src/lib/lease/pdf.tsx           lease PDF document
src/lib/lease/finalize.ts       lock → PDF → append annexes → store → email
src/lib/inventory/template.ts   rooms, elements, inventory lines, prefills
src/lib/inventory/pdf.tsx       inventory PDF document
src/lib/inventory/finalize.ts   lock → PDF → store → email
src/lib/pdf/merge.ts            pdf-lib append helper
src/lib/pdf/certificate.tsx     shared "Certificat de signature" page
src/app/login/page.tsx
src/app/admin/page.tsx          owner dashboard (status, tenant access, conditions)
src/app/bail/page.tsx           lease form + preview + signing (both roles)
src/app/edl/page.tsx            mobile inventory (owner)
src/app/api/...                 route handlers (listed per task)
src/components/SignaturePad.tsx
src/components/PhotoQueue.ts    IndexedDB-backed upload queue
scripts/seed.ts                 load private/seed.json into DB
scripts/upload-annexes.ts       extract pages, upload annexes to R2, register rows
tests/                          vitest
```

---

### Task 1: Scaffold, schema, test harness

**Files:**
- Create: Next.js app at repo root, `prisma/schema.prisma`, `src/lib/db.ts`, `vitest.config.ts`, `.env.example`, `private/.gitkeep`
- Modify: `.gitignore` (add `.env*` except `.env.example`, `private/*` except `.gitkeep`, `node_modules`, `.next`)

**Interfaces:**
- Produces Prisma models:
  - `User { id String @id @default(cuid()), username String @unique, passwordHash String, role Role, active Boolean @default(true) }`, `enum Role { OWNER TENANT }`
  - `Lease { id, conditions Json, ownerFields Json @default("{}"), tenantFields Json @default("{}"), lockedAt DateTime?, pdfKey String? }`
  - `Signature { id, docType DocType, docId String, phase Phase?, role Role, signerName String, mention String, imagePng String, ip String, userAgent String, contentHash String, passwordVerified Boolean @default(false), signedAt DateTime @default(now()) }`, `enum DocType { LEASE INVENTORY }`, `enum Phase { ENTREE SORTIE }`
  - `Inventory { id, leaseId String, structure Json, values Json @default("{}"), entreeLockedAt DateTime?, entreePdfKey String? }`
  - `Photo { id, inventoryId String, phase Phase, sectionKey String, r2Key String @unique, caption String?, takenAt DateTime }`
  - `Annex { id, title String, position Int, r2Key String }`
- Produces `db` (PrismaClient singleton) from `src/lib/db.ts`.

- [ ] **Step 1:** `npx create-next-app@15 . --ts --tailwind --app --src-dir --eslint --use-npm --no-import-alias` (keep existing README/.gitignore content), install deps from Tech Stack, `npx prisma init`.
- [ ] **Step 2:** Write the schema above; `npx prisma migrate dev --name init` against a local Postgres (`docker run -e POSTGRES_PASSWORD=pg -p 5432:5432 postgres:16`).
- [ ] **Step 3:** Add a smoke test `tests/smoke.test.ts`: `expect(1).toBe(1)`; `npx vitest run` → PASS. Add `"test": "vitest run"` script.
- [ ] **Step 4:** `npm run build` → succeeds.
- [ ] **Step 5:** Commit `chore: scaffold Next.js app with Prisma schema`.

### Task 2: Authentication

**Files:**
- Create: `src/lib/auth.ts`, `src/app/login/page.tsx`, `src/app/api/login/route.ts`, `src/app/api/logout/route.ts`, `src/app/api/tenant-access/route.ts`, `src/middleware.ts`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Produces in `src/lib/auth.ts`:
  - `ensureOwner(): Promise<void>` — upsert OWNER from `OWNER_USERNAME`/`OWNER_PASSWORD` (called on login).
  - `verifyCredentials(username: string, password: string): Promise<User | null>` — null if inactive.
  - `getSession(): Promise<{ userId?: string; role?: Role }>` (iron-session cookie `habitat`, httpOnly, secure in prod, 30 days).
  - `requireRole(...roles: Role[]): Promise<User>` — throws `HttpError(401|403)`.
  - `createTenantAccess(): Promise<{ username: string; password: string }>` — replaces any existing TENANT; username `locataire-<4 digits>`, password 12 chars from an unambiguous alphabet.
- `POST /api/tenant-access` (OWNER) returns the credentials once.
- Middleware redirects unauthenticated requests on `/admin`, `/bail`, `/edl` to `/login`; after login OWNER → `/admin`, TENANT → `/bail`.

- [ ] **Step 1: Failing tests** in `tests/auth.test.ts` (test DB via `DATABASE_URL` of a `habitat_test` database, reset with `prisma migrate reset --force` in a vitest globalSetup):
  - `verifyCredentials` returns the user for the right password, null for a wrong one, null for `active=false`.
  - `createTenantAccess` called twice leaves exactly one TENANT, and the first password no longer verifies.
  - `requireRole('OWNER')` with a TENANT session throws status 403.
- [ ] **Step 2:** `npx vitest run tests/auth.test.ts` → FAIL.
- [ ] **Step 3:** Implement the interfaces above + login page (username, password, "Se connecter").
- [ ] **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: owner/tenant authentication`.

### Task 3: Templates and seed

**Files:**
- Create: `src/lib/lease/template.ts`, `src/lib/inventory/template.ts`, `scripts/seed.ts`, `private/seed.example.json` (committed, fake values)
- Test: `tests/templates.test.ts`

**Interfaces:**
- `lease/template.ts` exports:
  - `type LeaseFieldDef = { key: string; label: string; filledBy: 'OWNER' | 'TENANT'; type: 'text' | 'email' | 'tel' | 'date' | 'choice'; options?: string[]; required: boolean }`
  - `LEASE_FIELDS: LeaseFieldDef[]` — TENANT: `tenantBirth` (date et lieu de naissance), `tenantAddress`, `tenantEmail`, `tenantPhone`. OWNER: `ownerEmail`, `ownerPhone`, `startDate`, `iban`, `visaNumber`, `heating` (options `individuel électrique` / `individuel gaz` / `collectif`), `noiseZone` (`est` / `n'est pas`), `pastDisaster` (`n'a pas subi` / `a subi`), `signPlace`, `signDate`.
  - `type LeaseConditions` — every value pre-printed in the source contract: owner identity + address, tenant identity, dwelling description (address, localisation, lot, period, surface, rooms, balcony, parking), rent 650/charges 30/total 680 and amounts in words, deposit 700, IRL quarter/value, payment window, construction period, etc.
  - `leaseSections(c: LeaseConditions, f: Record<string,string>): Section[]` where `Section = { title: string; blocks: Block[] }` and `Block = { kind: 'p'; text: string } | { kind: 'table'; rows: [string, string][] } | { kind: 'list'; ordered: boolean; items: string[] }` — the full text of sections "Conditions essentielles", I–XII and "Signatures", with values interpolated and empty fields rendered as "…". Includes the Visale sentence change.
- `inventory/template.ts` exports:
  - `type InventoryStructure = { meters: string[]; keys: string[]; rooms: { key: string; title: string; elements: string[] }[]; furniture: { key: string; room: string; label: string; mandatory: boolean }[] }`
  - `INVENTORY_STRUCTURE` — exactly the rows of the source document (5 meters, 5 key rows, 8 rooms with their elements, 36 furniture lines, ★ = mandatory).
  - `INVENTORY_PREFILL: Record<string, { nature?: string; entree?: 'N'|'B'|'U'|'M'; obs?: string; qty?: string }>` keyed `room.<roomKey>.<index>` / `furn.<key>`: plan de travail N "Neuf"; lit 160×190 qty 1 B "Très bon état"; lit 90×200 qty 1 B "Bon état"; meuble de salon qty 1 U "Quelques détériorations — voir photos"; réfrigérateur, four qty 1 N "Neuf"; plaques qty 1 N "Neuves".
  - Each room also gets an extra free row "Autre élément" (label editable on site).
- `scripts/seed.ts`: reads `private/seed.json` (`{ conditions: LeaseConditions }`), creates the single Lease if none exists, and its Inventory with `structure = INVENTORY_STRUCTURE` and `values` = prefill. Idempotent. `npm run seed`.

- [ ] **Step 1: Failing tests:** `LEASE_FIELDS` filter by TENANT gives exactly the 4 keys above; `leaseSections` output contains "Le visa certifié a été remis au bailleur" and not "est annexé au présent bail"; `INVENTORY_STRUCTURE.rooms.map(r=>r.key)` equals `['entree','sejour','chambre1','chambre2','sdb','wc','balcon','parking']`; furniture count 36; running seed twice leaves 1 Lease and 1 Inventory.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (copy text verbatim from the source PDFs; read them with `pdftotext -layout`). **Step 4:** Run → PASS.
- [ ] **Step 5:** Create the real `private/seed.json` from the source contract (not committed), run seed locally. Commit `feat: lease and inventory templates with private seed`.

### Task 4: Lease form and preview

**Files:**
- Create: `src/app/bail/page.tsx`, `src/app/api/lease/route.ts` (GET), `src/app/api/lease/fields/route.ts` (PATCH), `src/components/LeasePreview.tsx`, `src/app/admin/page.tsx`
- Test: `tests/lease-api.test.ts`

**Interfaces:**
- Consumes `requireRole`, `LEASE_FIELDS`, `leaseSections`, `invalidateSignatures` (Task 5). **Execute Task 5 before Task 4.**
- `PATCH /api/lease/fields` body `{ key: string; value: string }`: allowed only if the field's `filledBy` equals the caller's role; 403 otherwise; 409 if lease locked. Writes to `ownerFields`/`tenantFields`, then calls `invalidateSignatures('LEASE', lease.id)`.
- `GET /api/lease` returns `{ fields, conditions, signatures: {role, signerName, signedAt}[], locked: boolean }`.
- `/bail`: "Vos informations" (only the caller's fields, autosave on blur), then full preview (`LeasePreview` renders `leaseSections` as HTML), then signing block (Task 5).
- `/admin`: lease status (fields missing per party, signatures), "Créer l'accès locataire" button showing the credentials + site URL once, link to `/bail` and `/edl`, editable conditions form (PATCH `/api/lease/conditions`, OWNER only, same invalidation rule).

- [ ] **Step 1: Failing tests:** TENANT PATCH `tenantEmail` → 200 and stored; TENANT PATCH `iban` → 403 and unchanged; OWNER PATCH `tenantEmail` → 403; PATCH when `lockedAt` set → 409; TENANT PATCH `/api/lease/conditions` → 403.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Manual check on a 375 px viewport: fields usable, preview readable. Commit `feat: lease form, preview and owner dashboard`.

### Task 5: Signing core and signature pad

**Files:**
- Create: `src/lib/signing.ts`, `src/components/SignaturePad.tsx`, `src/app/api/lease/sign/route.ts`
- Test: `tests/signing.test.ts`

**Interfaces:**
- `contentHash(content: unknown): string` — SHA-256 hex of a stable JSON serialization (sorted keys).
- `recordSignature(input: { docType: DocType; docId: string; phase?: Phase; role: Role; signerName: string; mention: string; imagePng: string; ip: string; userAgent: string; content: unknown; passwordVerified?: boolean }): Promise<Signature>` — replaces an existing signature of the same docType/docId/phase/role.
- `invalidateSignatures(docType: DocType, docId: string, phase?: Phase): Promise<number>`.
- `bothSigned(docType: DocType, docId: string, phase?: Phase): Promise<boolean>`.
- `POST /api/lease/sign` body `{ signerName, mention, imagePng }`: 422 if any required field of LEASE_FIELDS is empty or mention ≠ "Lu et approuvé" (case/space-insensitive); content hashed = `{ conditions, ownerFields, tenantFields }`; after recording, if `bothSigned` → call `finalizeLease(leaseId)` (Task 7; until then no-op).
- `SignaturePad` props `{ onChange(png: string | null): void }`, "Effacer" button, touch-friendly, min height 180 px.

- [ ] **Step 1: Failing tests:** `contentHash({a:1,b:2}) === contentHash({b:2,a:1})`; record OWNER then TENANT → `bothSigned` true; then `invalidateSignatures` → 2 removed and `bothSigned` false; signing with an empty required field → 422; mention "lu et approuvé " accepted.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: electronic signature recording`.

### Task 6: R2, annexes, lease PDF

**Files:**
- Create: `src/lib/r2.ts`, `src/lib/pdf/merge.ts`, `src/lib/pdf/certificate.tsx`, `src/lib/lease/pdf.tsx`, `scripts/upload-annexes.ts`, `src/app/api/lease/pdf/route.ts` (GET preview PDF, both roles)
- Test: `tests/pdf.test.ts`

**Interfaces:**
- `r2.ts`: `putObject(key: string, body: Buffer | Uint8Array, contentType: string): Promise<void>`, `getObject(key: string): Promise<Buffer>`, `presignPut(key: string, contentType: string, seconds = 900): Promise<string>`, `presignGet(key: string, seconds = 900): Promise<string>`.
- `merge.ts`: `appendPdfs(base: Uint8Array, others: Uint8Array[]): Promise<Uint8Array>`; `extractPages(src: Uint8Array, from: number, to: number): Promise<Uint8Array>` (1-based inclusive).
- `certificate.tsx`: `<CertificatePage signatures={Signature[]} contentHash={string} />` — table: rôle, nom, mention, date/heure (Europe/Paris), IP, navigateur, mot de passe vérifié (oui/non), image.
- `lease/pdf.tsx`: `renderLeasePdf(lease: Lease, signatures: Signature[]): Promise<Uint8Array>` — A4, header "Contrat de location — Logement meublé", footer "Page x / y", sections from `leaseSections`, signature block with images + mentions, then certificate page.
- `scripts/upload-annexes.ts <notice.pdf> <ddt.pdf> <errial.pdf>`: uploads notice whole, DDT pages 14–23, ERRIAL whole as `annexes/1-notice.pdf`, `annexes/2-dpe.pdf`, `annexes/3-errial.pdf`; upserts `Annex` rows (titles "Notice d'information", "Diagnostic de performance énergétique", "État des risques") positions 1–3.

- [ ] **Step 1: Failing tests:** `extractPages` of a generated 23-page PDF (pdf-lib) 14..23 → 10 pages; `appendPdfs` page count = sum; `renderLeasePdf` returns bytes starting with `%PDF` and its extracted text (pdf-lib can't read text — use `pdf-parse` dev dep) contains "Le visa certifié a été remis au bailleur" and "Certificat de signature".
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Run `upload-annexes` against the real bucket with the three files from `~/Téléchargements`; open `/api/lease/pdf` and eyeball the layout. Commit `feat: lease PDF and annex handling`.

### Task 7: Mail and lease finalization

**Files:**
- Create: `src/lib/mail.ts`, `src/lib/lease/finalize.ts`
- Modify: `src/app/api/lease/sign/route.ts` (call finalize)
- Test: `tests/finalize-lease.test.ts`

**Interfaces:**
- `mail.ts`: `sendMail(input: { to: string[]; subject: string; text: string; attachments?: { filename: string; content: Uint8Array }[] }): Promise<void>` via nodemailer `service: 'gmail'` with `GMAIL_USER`/`GMAIL_APP_PASSWORD`; `fromName` "Habitat — Location".
- `finalize.ts`: `finalizeLease(leaseId: string, deps = { sendMail, putObject, getObject }): Promise<void>` — sets `lockedAt`, renders PDF, appends annexes in `position` order, stores `leases/<id>/bail-signe.pdf`, saves `pdfKey`, emails `tenantFields.tenantEmail` + `OWNER_EMAIL` with subject "Votre contrat de location signé" (attachment `Contrat de location.pdf`, or link if > 20 MB). Idempotent: does nothing if `pdfKey` already set.
- `/bail` and `/admin` show "Télécharger le bail signé" (presigned GET) once locked.

- [ ] **Step 1: Failing tests** with injected fake deps: finalize sends exactly one mail to both addresses with one attachment whose bytes start with `%PDF`; second call sends nothing; with a fake 21 MB PDF the mail has no attachment and the text contains an `https://` link.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: lease finalization and email`.

### Task 8: Mobile inventory (move-in) form

**Files:**
- Create: `src/app/edl/page.tsx`, `src/components/edl/*` (Section nav, ElementRow with N/B/U/M buttons, MetersTable, KeysTable, FurnitureList), `src/app/api/inventory/route.ts` (GET), `src/app/api/inventory/values/route.ts` (PATCH), `src/lib/inventory/draft.ts`
- Test: `tests/inventory-api.test.ts`, `tests/draft.test.ts`

**Interfaces:**
- Values keys: `ident.type` (= "Entrée"), `ident.datetime`, `ident.heating`, `parties.ownerRep`, `parties.tenantRep`, `parties.ownerContact`, `parties.tenantContact`, `meter.<i>.number|entree`, `key.<i>.entree|obs`, `room.<roomKey>.<i>.nature|entree|obs`, `room.<roomKey>.extra.label|nature|entree|obs`, `furn.<key>.qty|entree|obs`, `general.obs`. Phase ENTREE only writes `*.entree`, never `*.sortie`.
- `PATCH /api/inventory/values` (OWNER only) body `{ changes: Record<string,string> }` — batch; 409 if entrée locked; calls `invalidateSignatures('INVENTORY', id, 'ENTREE')`.
- `draft.ts` (browser): `saveDraft(id: string, changes: Record<string,string>)`, `loadDraft(id): Record<string,string>`, `clearDraftKeys(id, keys: string[])` — localStorage, wrapped in try/catch. Client sends changes debounced 800 ms; keeps them in draft until the PATCH succeeds; on load merges server values ← draft.
- UI: one section per screen, sticky bottom bar "◀ Précédent / Suivant ▶", progress "3/12", sync badge ("Enregistré" / "N en attente"), N/B/U/M buttons ≥ 44 px, legend reminder at top.

- [ ] **Step 1: Failing tests:** TENANT PATCH → 403; OWNER PATCH `room.wc.0.entree='B'` stored; PATCH after lock → 409; `loadDraft` after `saveDraft` returns the changes and `clearDraftKeys` removes only the given keys; merge function gives draft precedence over server for the same key.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Manual: on a phone-sized viewport fill a room, reload, values intact; kill network in devtools, edit, restore, badge returns to "Enregistré". Commit `feat: mobile move-in inventory form`.

### Task 9: Photos

**Files:**
- Create: `src/components/PhotoQueue.ts`, `src/components/edl/PhotoBlock.tsx`, `src/app/api/photos/presign/route.ts` (POST), `src/app/api/photos/route.ts` (POST register, DELETE), `src/app/api/photos/[id]/route.ts` (GET → redirect to presigned)
- Test: `tests/photos-api.test.ts`, `tests/photo-queue.test.ts` (fake-indexeddb)

**Interfaces:**
- `PhotoBlock` props `{ inventoryId: string; sectionKey: string; phase: 'ENTREE' }` — button "📷 Prendre une photo" = `<input type="file" accept="image/*" capture="environment">` (multiple allowed), thumbnails grid, optional caption, delete (only before lock). Section keys: room keys + `furniture`.
- Compression: `browser-image-compression` with `{ maxWidthOrHeight: 1600, initialQuality: 0.7, fileType: 'image/jpeg' }` (also converts HEIC where the browser decodes it).
- `PhotoQueue`: `enqueue(item: { localId: string; inventoryId: string; sectionKey: string; phase: Phase; blob: Blob; takenAt: string; caption?: string }): Promise<void>`, `process(): Promise<void>` (presign → PUT to R2 → register; retries with backoff 2,4,8…60 s, also on `online` event), `pending(): Promise<number>`, `subscribe(cb)`. Items persist in IndexedDB until registered.
- `POST /api/photos/presign` (OWNER) `{ inventoryId, sectionKey, phase }` → `{ key: "inventories/<id>/<phase>/<sectionKey>/<cuid>.jpg", url }`. `POST /api/photos` registers `{ key, inventoryId, sectionKey, phase, takenAt, caption }` — rejects keys not under `inventories/<id>/`, idempotent on `r2Key`.
- Signing screen is disabled while `pending() > 0`.

- [ ] **Step 1: Failing tests:** presign as TENANT → 403; register with a key outside the inventory prefix → 400; registering the same key twice → one Photo row; queue: with an uploader that fails twice then succeeds, after `process()` runs ×3 `pending()` = 0 and the uploader was called 3 times; item survives re-instantiating the queue (persistence).
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Configure R2 CORS (allow PUT from the app origin and localhost). Manual on a real phone: take 3 photos in airplane mode → "3 en attente" → reconnect → uploaded, thumbnails shown. Commit `feat: per-room photos with offline queue`.

### Task 10: Inventory signing, PDF and email

**Files:**
- Create: `src/lib/inventory/pdf.tsx`, `src/lib/inventory/finalize.ts`, `src/app/api/inventory/sign/route.ts`, `src/components/edl/SignStep.tsx`
- Test: `tests/inventory-finalize.test.ts`

**Interfaces:**
- `POST /api/inventory/sign` (OWNER session) body `{ role: 'OWNER'|'TENANT'; signerName; mention; imagePng; tenantPassword?: string }`: mention must be "Certifié exact"; TENANT requires `tenantPassword` that verifies against the TENANT user (else 401, nothing recorded), stored with `passwordVerified=true`; OWNER signerName different from conditions' owner name → stored in `values['parties.ownerRep']`. Content hashed = `{ structure, values, photoKeys }`. When both signed → `finalizeInventory(id, 'ENTREE')`.
- `renderInventoryPdf(inv: Inventory, photos: Photo[], signatures: Signature[], phase: 'ENTREE'): Promise<Uint8Array>` — sections 1–9 as tables (Sortie columns printed empty), each room followed by its photos (2 per row, caption + "pris le dd/mm/yyyy à HH:MM"), images re-downscaled to max 1000 px for the PDF, "représentée par" line when set, signature block "Entrée — fait à …, le …", certificate page.
- `finalizeInventory(id: string, phase: 'ENTREE', deps)`: same pattern as `finalizeLease` (lock `entreeLockedAt`, store `inventories/<id>/edl-entree.pdf`, email tenant + owner, subject "État des lieux d'entrée et inventaire", 20 MB fallback to link). Idempotent.
- `SignStep`: recap of empty fields count, pending photos count (blocks if > 0), owner signs (name prefilled with owner name, editable), then "Passez le téléphone au locataire" → tenant name, password, mention, signature.

- [ ] **Step 1: Failing tests:** tenant sign with wrong password → 401 and no Signature row; correct password → `passwordVerified` true; owner signerName "Autre Personne" → PDF text contains "représentée par Autre Personne"; finalize with 2 photos → PDF text contains both room photo headers and "Certificat de signature", mail sent once; PDF > 20 MB (fake) → link instead of attachment.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: inventory signing, PDF and email`.

### Task 11: Deploy to Railway and dress rehearsal

**Files:**
- Create: `railway.json` (build `npm run build`, start `npx prisma migrate deploy && npm start`), `README.md` (setup: env vars, seed, annex upload, R2 CORS, Gmail app password)

- [ ] **Step 1:** Railway: new project from GitHub repo, add PostgreSQL, set all env vars from Global Constraints. If Gmail SMTP times out from Railway (plan blocks SMTP), switch `sendMail` to the Gmail API over HTTPS behind the same interface and note it in README.
- [ ] **Step 2:** Run `npm run seed` and `upload-annexes` against production (`railway run`).
- [ ] **Step 3:** Full rehearsal on a real phone over mobile data: owner fills lease fields, creates tenant access, tenant (second browser) fills + signs, owner signs → both receive the lease PDF with 3 annexes. Inventory: fill 2 rooms, 4 photos (one in airplane mode), both sign → both receive the PDF with photos.
- [ ] **Step 4:** Reset rehearsal data (delete signatures, unlock, clear test values/photos) via a one-off script `scripts/reset-rehearsal.ts`, keeping conditions and annexes.
- [ ] **Step 5:** Commit `chore: Railway deployment`, push to `origin main`.
