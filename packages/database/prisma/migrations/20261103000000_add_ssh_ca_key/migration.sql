-- Hub SSH CA custody: one row per logical CA slot; the ed25519 private key is
-- stored only KEK-wrapped (AES-256-GCM), never in plaintext.
CREATE TABLE "SshCaKey" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "publicKeyOpenSsh" TEXT NOT NULL,
    "privateKeyWrapped" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "SshCaKey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SshCaKey_name_key" ON "SshCaKey"("name");

-- Audit column: keep the row if the bootstrapping admin is deleted, null the reference.
ALTER TABLE "SshCaKey" ADD CONSTRAINT "SshCaKey_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
