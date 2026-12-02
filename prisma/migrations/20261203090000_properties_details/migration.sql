-- Étape 2 : identité, description et modèle d'état des lieux par bien ; colocataires ; signataire.
-- Migration additive : seules des colonnes sont ajoutées. La seule écriture de données remplit
-- le bien repris (compte acc_legacy), et uniquement si son identité est encore vide (rejouable).

-- 1. Nouvelles colonnes
ALTER TABLE "Property" ADD COLUMN "owner" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN "description" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN "inventoryTemplate" JSONB;

ALTER TABLE "Unit" ADD COLUMN "rooms" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "description" TEXT NOT NULL DEFAULT '';

ALTER TABLE "LeaseTenant" ADD COLUMN "fullName" TEXT NOT NULL DEFAULT '',
ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "fields" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "Signature" ADD COLUMN "userId" TEXT;

ALTER TABLE "Lease" ADD COLUMN "solidarity" BOOLEAN NOT NULL DEFAULT false;

-- 2. Index
CREATE INDEX "Signature_docType_docId_idx" ON "Signature"("docType", "docId");

-- REPRISE : remplissage du bien repris depuis son bail (conditions, ownerFields) et son état des lieux.
UPDATE "Property" p SET
  "owner" = jsonb_build_object(
    'ownerName',   COALESCE(l."conditions"->>'ownerName', ''),
    'ownerBirth',  COALESCE(l."conditions"->>'ownerBirth', ''),
    'ownerStreet', COALESCE(l."ownerFields"->>'ownerStreet', ''),
    'ownerCity',   COALESCE(l."conditions"->>'ownerCity', ''),
    'ownerEmail',  COALESCE(l."ownerFields"->>'ownerEmail', ''),
    'ownerPhone',  COALESCE(l."ownerFields"->>'ownerPhone', ''),
    'iban',        COALESCE(l."ownerFields"->>'iban', '')
  ),
  "description" = jsonb_build_object(
    'dwellingSummary',    COALESCE(l."conditions"->>'dwellingSummary', ''),
    'address',            COALESCE(l."conditions"->>'address', ''),
    'localisation',       COALESCE(l."conditions"->>'localisation', ''),
    'housingType',        COALESCE(l."conditions"->>'housingType', ''),
    'legalRegime',        COALESCE(l."conditions"->>'legalRegime', ''),
    'constructionPeriod', COALESCE(l."conditions"->>'constructionPeriod', ''),
    'surface',            COALESCE(l."conditions"->>'surface', ''),
    'mainRooms',          COALESCE(l."conditions"->>'mainRooms', ''),
    'otherParts',         COALESCE(l."conditions"->>'otherParts', ''),
    'hotWater',           COALESCE(l."conditions"->>'hotWater', ''),
    'privateAccessories', COALESCE(l."conditions"->>'privateAccessories', ''),
    'commonParts',        COALESCE(l."conditions"->>'commonParts', ''),
    'itTech',             COALESCE(l."conditions"->>'itTech', ''),
    'edlAddress',         COALESCE(l."conditions"->>'edlAddress', ''),
    'edlLocalisation',    COALESCE(l."conditions"->>'edlLocalisation', ''),
    'edlDescription',     COALESCE(l."conditions"->>'edlDescription', ''),
    'parkingNumber',      COALESCE(l."conditions"->>'parkingNumber', '')
  ),
  "inventoryTemplate" = (SELECT i."structure" FROM "Inventory" i WHERE i."leaseId" = l."id" ORDER BY i."id" LIMIT 1)
FROM "Lease" l
WHERE l."propertyId" = p."id"
  AND p."accountId" = 'acc_legacy'
  AND p."owner" = '{}'::jsonb;
