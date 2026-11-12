-- CreateEnum
CREATE TYPE "StackPhase" AS ENUM ('Pending', 'Reconciling', 'Fulfilled', 'Degraded', 'Paused', 'Terminating');

-- CreateEnum
CREATE TYPE "StackProvisioningStatus" AS ENUM ('requested', 'ok', 'failed');

-- CreateTable
CREATE TABLE "Stack" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "doc" JSONB NOT NULL,
    "phase" "StackPhase" NOT NULL DEFAULT 'Pending',
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "reconcileIntervalSeconds" INTEGER,
    "image" TEXT,
    "organizationId" TEXT NOT NULL,
    "zoneId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Stack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StackProvisioning" (
    "id" TEXT NOT NULL,
    "stackId" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "serverId" TEXT,
    "requestId" TEXT NOT NULL,
    "reprovision" BOOLEAN NOT NULL DEFAULT false,
    "status" "StackProvisioningStatus" NOT NULL DEFAULT 'requested',
    "error" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3),

    CONSTRAINT "StackProvisioning_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Stack_organizationId_idx" ON "Stack"("organizationId");

-- CreateIndex
CREATE INDEX "Stack_organizationId_phase_idx" ON "Stack"("organizationId", "phase");

-- CreateIndex
CREATE INDEX "Stack_zoneId_idx" ON "Stack"("zoneId");

-- CreateIndex
CREATE INDEX "StackProvisioning_stackId_idx" ON "StackProvisioning"("stackId");

-- CreateIndex
CREATE UNIQUE INDEX "StackProvisioning_stackId_hostId_key" ON "StackProvisioning"("stackId", "hostId");

-- AddForeignKey
ALTER TABLE "Stack" ADD CONSTRAINT "Stack_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Stack" ADD CONSTRAINT "Stack_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Zone"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StackProvisioning" ADD CONSTRAINT "StackProvisioning_stackId_fkey" FOREIGN KEY ("stackId") REFERENCES "Stack"("id") ON DELETE CASCADE ON UPDATE CASCADE;
