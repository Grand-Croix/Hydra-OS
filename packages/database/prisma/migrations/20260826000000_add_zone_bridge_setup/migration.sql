-- CreateTable
CREATE TABLE "ZoneBridgeSetup" (
    "zoneId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "secretIdEncrypted" TEXT NOT NULL,
    "userPasswordEncrypted" TEXT NOT NULL,
    "ipmiPasswordEncrypted" TEXT NOT NULL,
    "sshPublicKey" TEXT NOT NULL,
    "sshPrivateKeyEncrypted" TEXT NOT NULL,
    "keyVersion" INTEGER NOT NULL,
    "nomadNodePool" TEXT NOT NULL,
    "nomadDatacenter" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "importedAt" TIMESTAMP(3),

    CONSTRAINT "ZoneBridgeSetup_pkey" PRIMARY KEY ("zoneId")
);

-- CreateIndex
CREATE UNIQUE INDEX "ZoneBridgeSetup_roleId_key" ON "ZoneBridgeSetup"("roleId");

-- AddForeignKey
ALTER TABLE "ZoneBridgeSetup" ADD CONSTRAINT "ZoneBridgeSetup_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Zone"("id") ON DELETE CASCADE ON UPDATE CASCADE;
