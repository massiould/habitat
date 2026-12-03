-- CreateEnum
CREATE TYPE "IssueStatus" AS ENUM ('OUVERT', 'EN_COURS', 'RESOLU');

-- CreateEnum
CREATE TYPE "IssueCategory" AS ENUM ('FUITE', 'CHAUFFAGE', 'ELECTROMENAGER', 'ELECTRICITE', 'SERRURE', 'AUTRE');

-- CreateTable
CREATE TABLE "Issue" (
    "id" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "category" "IssueCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "IssueStatus" NOT NULL DEFAULT 'OUVERT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ownerSeenAt" TIMESTAMP(3),
    "tenantSeenAt" TIMESTAMP(3),
    "ownerMailedAt" TIMESTAMP(3),
    "tenantMailedAt" TIMESTAMP(3),

    CONSTRAINT "Issue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssueMessage" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "authorId" TEXT,
    "authorRole" "Role",
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IssueMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssuePhoto" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "messageId" TEXT,
    "r2Key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IssuePhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Issue_leaseId_idx" ON "Issue"("leaseId");

-- CreateIndex
CREATE INDEX "IssueMessage_issueId_createdAt_idx" ON "IssueMessage"("issueId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "IssuePhoto_r2Key_key" ON "IssuePhoto"("r2Key");

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueMessage" ADD CONSTRAINT "IssueMessage_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "Issue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssuePhoto" ADD CONSTRAINT "IssuePhoto_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "Issue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssuePhoto" ADD CONSTRAINT "IssuePhoto_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "IssueMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

