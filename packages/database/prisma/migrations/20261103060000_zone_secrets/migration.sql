-- CreateEnum
CREATE TYPE "ZoneSecretPurpose" AS ENUM ('ZABBIX_SNMP', 'ZABBIX_NETRIS', 'ZABBIX_THANOS');

-- AlterTable
ALTER TABLE "DeviceSecretAuditEvent" ADD COLUMN     "zoneSecretPurpose" "ZoneSecretPurpose";

-- CreateTable
CREATE TABLE "ZoneSecret" (
    "id" TEXT NOT NULL,
    "zoneId" TEXT NOT NULL,
    "purpose" "ZoneSecretPurpose" NOT NULL,
    "kind" "DeviceSecretKind" NOT NULL,
    "version" INTEGER NOT NULL,
    "ephPub" BYTEA NOT NULL,
    "ciphertext" BYTEA NOT NULL,
    "tag" BYTEA NOT NULL,
    "zoneKeyId" TEXT NOT NULL,
    "keyGen" INTEGER NOT NULL,
    "invalidatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,

    CONSTRAINT "ZoneSecret_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ZoneSecret_zoneId_purpose_version_key" ON "ZoneSecret"("zoneId", "purpose", "version");

-- AddForeignKey
ALTER TABLE "ZoneSecret" ADD CONSTRAINT "ZoneSecret_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Zone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZoneSecret" ADD CONSTRAINT "ZoneSecret_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
