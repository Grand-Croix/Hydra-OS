-- CreateEnum
CREATE TYPE "BridgeNomadCertTrigger" AS ENUM ('ON_CONNECT', 'ROTATION');

-- CreateTable
CREATE TABLE "BridgeNomadCertIssuance" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "bridgeId" TEXT NOT NULL,
    "zoneId" TEXT NOT NULL,
    "serialNumber" TEXT NOT NULL,
    "fingerprintSha256" TEXT NOT NULL,
    "commonName" TEXT NOT NULL,
    "trigger" "BridgeNomadCertTrigger" NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BridgeNomadCertIssuance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BridgeNomadCertIssuance_bridgeId_issuedAt_idx" ON "BridgeNomadCertIssuance"("bridgeId", "issuedAt" DESC);
