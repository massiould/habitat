-- Locataire : mot de passe personnel + email vérifié ; initiales des deux parties
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "email" TEXT;
ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "emailCodeHash" TEXT;
ALTER TABLE "User" ADD COLUMN "emailCodeFor" TEXT;
ALTER TABLE "User" ADD COLUMN "emailCodeExpires" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "emailCodeAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "emailCodeSentAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "initialsPng" TEXT;
-- le locataire existant (mot de passe provisoire) devra choisir le sien et vérifier son email
UPDATE "User" SET "mustChangePassword" = true WHERE "role" = 'TENANT';
