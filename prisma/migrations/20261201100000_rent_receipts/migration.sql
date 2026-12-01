-- Quittances de loyer
CREATE TABLE "RentReceipt" (
    "id" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "firstDay" INTEGER,
    "lastDay" INTEGER,
    "rentCents" INTEGER NOT NULL,
    "chargesCents" INTEGER NOT NULL,
    "paidOn" TIMESTAMP(3) NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pdfKey" TEXT,
    "emailedTo" TEXT,
    "emailedAt" TIMESTAMP(3),

    CONSTRAINT "RentReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RentReceipt_leaseId_period_key" ON "RentReceipt"("leaseId", "period");
