-- Append-only issuance ledger: one row per signed operator certificate, so the
-- serial (revocation handle) and validity window survive restarts and log rotation.

-- CreateTable
CREATE TABLE "SshCaCertificateIssuance" (
    "id" TEXT NOT NULL,
    "caKeyId" TEXT NOT NULL,
    "serial" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "principals" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "userKeyFingerprint" TEXT NOT NULL,
    "validAfter" TIMESTAMP(3) NOT NULL,
    "validBefore" TIMESTAMP(3) NOT NULL,
    "issuedById" TEXT,
    "requestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SshCaCertificateIssuance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SshCaCertificateIssuance_serial_key" ON "SshCaCertificateIssuance"("serial");

-- CreateIndex
CREATE INDEX "SshCaCertificateIssuance_caKeyId_validBefore_idx" ON "SshCaCertificateIssuance"("caKeyId", "validBefore");

-- CreateIndex
CREATE INDEX "SshCaCertificateIssuance_createdAt_idx" ON "SshCaCertificateIssuance"("createdAt");
