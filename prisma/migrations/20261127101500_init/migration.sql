-- CreateEnum
CREATE TYPE "Role" AS ENUM ('OWNER', 'TENANT');

-- CreateEnum
CREATE TYPE "DocType" AS ENUM ('LEASE', 'INVENTORY');

-- CreateEnum
CREATE TYPE "Phase" AS ENUM ('ENTREE', 'SORTIE');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lease" (
    "id" TEXT NOT NULL,
    "conditions" JSONB NOT NULL,
    "ownerFields" JSONB NOT NULL DEFAULT '{}',
    "tenantFields" JSONB NOT NULL DEFAULT '{}',
    "lockedAt" TIMESTAMP(3),
    "pdfKey" TEXT,

    CONSTRAINT "Lease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Signature" (
    "id" TEXT NOT NULL,
    "docType" "DocType" NOT NULL,
    "docId" TEXT NOT NULL,
    "phase" "Phase",
    "role" "Role" NOT NULL,
    "signerName" TEXT NOT NULL,
    "mention" TEXT NOT NULL,
    "imagePng" TEXT NOT NULL,
    "ip" TEXT NOT NULL,
    "userAgent" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "passwordVerified" BOOLEAN NOT NULL DEFAULT false,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Signature_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Inventory" (
    "id" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "structure" JSONB NOT NULL,
    "values" JSONB NOT NULL DEFAULT '{}',
    "entreeLockedAt" TIMESTAMP(3),
    "entreePdfKey" TEXT,

    CONSTRAINT "Inventory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Photo" (
    "id" TEXT NOT NULL,
    "inventoryId" TEXT NOT NULL,
    "phase" "Phase" NOT NULL,
    "sectionKey" TEXT NOT NULL,
    "r2Key" TEXT NOT NULL,
    "caption" TEXT,
    "takenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Photo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Annex" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "r2Key" TEXT NOT NULL,

    CONSTRAINT "Annex_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "Photo_r2Key_key" ON "Photo"("r2Key");
