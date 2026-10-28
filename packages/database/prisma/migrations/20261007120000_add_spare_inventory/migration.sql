-- CreateEnum
CREATE TYPE "SparePartChangeType" AS ENUM ('Created', 'Increased', 'Decreased', 'DetailsUpdated', 'Removed');

-- CreateTable
CREATE TABLE "SparePart" (
    "id" TEXT NOT NULL,
    "zoneId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "manufacturerId" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "SparePart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SparePartAdjustment" (
    "id" TEXT NOT NULL,
    "sparePartId" TEXT NOT NULL,
    "changeType" "SparePartChangeType" NOT NULL,
    "quantityBefore" INTEGER NOT NULL,
    "quantityAfter" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT NOT NULL,

    CONSTRAINT "SparePartAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SparePart_zoneId_deletedAt_idx" ON "SparePart"("zoneId", "deletedAt");

-- CreateIndex
CREATE INDEX "SparePart_manufacturerId_idx" ON "SparePart"("manufacturerId");

-- CreateIndex
CREATE INDEX "SparePartAdjustment_sparePartId_createdAt_idx" ON "SparePartAdjustment"("sparePartId", "createdAt");

-- CreateIndex
CREATE INDEX "SparePartAdjustment_createdAt_idx" ON "SparePartAdjustment"("createdAt");

-- AddForeignKey
ALTER TABLE "SparePart" ADD CONSTRAINT "SparePart_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Zone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SparePart" ADD CONSTRAINT "SparePart_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SparePartAdjustment" ADD CONSTRAINT "SparePartAdjustment_sparePartId_fkey" FOREIGN KEY ("sparePartId") REFERENCES "SparePart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backs the guarded decrement so stock can never go negative.
ALTER TABLE "SparePart" ADD CONSTRAINT "SparePart_quantity_non_negative" CHECK ("quantity" >= 0);
