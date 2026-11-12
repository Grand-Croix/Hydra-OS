-- CreateTable
CREATE TABLE "SsoProvider" (
    "id" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "oidcConfig" TEXT,
    "samlConfig" TEXT,
    "providerId" TEXT NOT NULL,
    "userId" TEXT,
    "organizationId" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "domainVerificationToken" TEXT,
    "domainVerifiedAt" TIMESTAMP(3),
    "domainSupersededAt" TIMESTAMP(3),

    CONSTRAINT "SsoProvider_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SsoProvider_providerId_key" ON "SsoProvider"("providerId");

-- CreateIndex
-- A claimed domain is unique only once proven; unverified claims may coexist.
CREATE INDEX "SsoProvider_domain_idx" ON "SsoProvider"("domain");

-- CreateIndex
CREATE UNIQUE INDEX "SsoProvider_verified_domain_key" ON "SsoProvider"("domain") WHERE "domainVerifiedAt" IS NOT NULL;

-- CreateIndex
CREATE INDEX "SsoProvider_organizationId_idx" ON "SsoProvider"("organizationId");

-- CreateIndex
CREATE INDEX "SsoProvider_userId_idx" ON "SsoProvider"("userId");

-- AddForeignKey
ALTER TABLE "SsoProvider" ADD CONSTRAINT "SsoProvider_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SsoProvider" ADD CONSTRAINT "SsoProvider_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Grant the new organization:configure-sso permission to the owner system role, and backfill any
-- custom organization role that already holds manage-owners (full-control custom roles get sso control too).
INSERT INTO "Permission" ("id", "resource", "action", "description", "createdAt")
VALUES (gen_random_uuid(), 'organization', 'configure-sso', 'Configure organization single sign-on', now())
ON CONFLICT ("resource", "action") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT gen_random_uuid(), r.id, p.id
FROM "OrganizationMemberRole" r
CROSS JOIN "Permission" p
WHERE p."resource" = 'organization' AND p."action" = 'configure-sso'
  AND r."isSystem" = true AND r."organizationId" IS NULL
  AND r."archivedAt" IS NULL
  AND r."slug" = 'owner'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT gen_random_uuid(), r.id, p.id
FROM "OrganizationMemberRole" r
CROSS JOIN "Permission" p
WHERE p."resource" = 'organization' AND p."action" = 'configure-sso'
  AND r."isSystem" = false AND r."organizationId" IS NOT NULL
  AND r."archivedAt" IS NULL
  AND EXISTS (
    SELECT 1 FROM "RolePermission" rp
    JOIN "Permission" mo ON mo.id = rp."permissionId"
    WHERE rp."roleId" = r.id AND mo."resource" = 'organization' AND mo."action" = 'manage-owners'
  )
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
