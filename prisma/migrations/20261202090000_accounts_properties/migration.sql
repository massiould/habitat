-- Comptes, biens, rattachement des baux ; reprise des données existantes (aucune suppression).

-- 1. Enums et tables
CREATE TYPE "RentalMode" AS ENUM ('ENTIER', 'CHAMBRES');
CREATE TYPE "LeaseType" AS ENUM ('MEUBLE', 'VIDE');

CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "billingExempt" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AccountMember" (
    "accountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "AccountMember_pkey" PRIMARY KEY ("accountId","userId")
);

CREATE TABLE "Property" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "rentalMode" "RentalMode" NOT NULL DEFAULT 'ENTIER',
    "defaultLeaseType" "LeaseType" NOT NULL DEFAULT 'MEUBLE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Property_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Unit" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Unit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LeaseTenant" (
    "leaseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "LeaseTenant_pkey" PRIMARY KEY ("leaseId","userId")
);

-- 2. Nouvelles colonnes (propertyId nullable le temps de la reprise)
ALTER TABLE "Lease" ADD COLUMN "propertyId" TEXT;
ALTER TABLE "Lease" ADD COLUMN "unitId" TEXT;
ALTER TABLE "Lease" ADD COLUMN "type" "LeaseType" NOT NULL DEFAULT 'MEUBLE';
ALTER TABLE "Annex" ADD COLUMN "propertyId" TEXT;

-- 3. Garde-fou : la reprise suppose au plus un bail
DO $$
BEGIN
  IF (SELECT count(*) FROM "Lease") > 1 THEN
    RAISE EXCEPTION 'Reprise impossible : % baux trouvés, 1 attendu au plus', (SELECT count(*) FROM "Lease");
  END IF;
END $$;

-- 4. Compte historique
INSERT INTO "Account" ("id", "name", "billingExempt")
SELECT 'acc_legacy', 'Compte principal', true
WHERE EXISTS (SELECT 1 FROM "Lease") OR EXISTS (SELECT 1 FROM "User" WHERE "role" = 'OWNER');

-- 5. Bailleurs membres du compte
INSERT INTO "AccountMember" ("accountId", "userId")
SELECT 'acc_legacy', "id" FROM "User" WHERE "role" = 'OWNER';

-- 6. Un bien par bail
INSERT INTO "Property" ("id", "accountId", "label", "address")
SELECT 'prop_' || "id",
       'acc_legacy',
       COALESCE(NULLIF(split_part("conditions"->>'dwellingSummary', ' — ', 1), ''), 'Mon logement'),
       COALESCE("conditions"->>'address', '')
FROM "Lease";

-- 7. Rattachement des baux
UPDATE "Lease" SET "propertyId" = 'prop_' || "id";

-- 8. Annexes
UPDATE "Annex" SET "propertyId" = (SELECT "id" FROM "Property" LIMIT 1);

-- 9. Locataires du bail
INSERT INTO "LeaseTenant" ("leaseId", "userId")
SELECT l."id", u."id" FROM "User" u CROSS JOIN "Lease" l WHERE u."role" = 'TENANT';

-- 10. Contrainte
ALTER TABLE "Lease" ALTER COLUMN "propertyId" SET NOT NULL;

-- 11. Index et clés étrangères
CREATE INDEX "AccountMember_userId_idx" ON "AccountMember"("userId");
CREATE INDEX "Property_accountId_idx" ON "Property"("accountId");
CREATE INDEX "Unit_propertyId_idx" ON "Unit"("propertyId");
CREATE INDEX "LeaseTenant_userId_idx" ON "LeaseTenant"("userId");
CREATE INDEX "Lease_propertyId_idx" ON "Lease"("propertyId");

ALTER TABLE "AccountMember" ADD CONSTRAINT "AccountMember_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccountMember" ADD CONSTRAINT "AccountMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Property" ADD CONSTRAINT "Property_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Unit" ADD CONSTRAINT "Unit_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LeaseTenant" ADD CONSTRAINT "LeaseTenant_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LeaseTenant" ADD CONSTRAINT "LeaseTenant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
