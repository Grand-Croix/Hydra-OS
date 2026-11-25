-- A role is owner-capable only while it holds every tenant permission, so each custom role that holds
-- manage-owners gets the new key with the owner system role. No other role gets it.
INSERT INTO "Permission" ("id", "resource", "action", "description", "createdAt")
VALUES (gen_random_uuid(), 'organization', 'manage-identity-provider', 'Set, replace, or remove the SSO identity provider', now())
ON CONFLICT ("resource", "action") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT gen_random_uuid(), r.id, p.id
FROM "OrganizationMemberRole" r
CROSS JOIN "Permission" p
WHERE p."resource" = 'organization' AND p."action" = 'manage-identity-provider'
  AND r."isSystem" = true AND r."organizationId" IS NULL
  AND r."archivedAt" IS NULL
  AND r."slug" = 'owner'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT gen_random_uuid(), r.id, p.id
FROM "OrganizationMemberRole" r
CROSS JOIN "Permission" p
WHERE p."resource" = 'organization' AND p."action" = 'manage-identity-provider'
  AND r."isSystem" = false AND r."organizationId" IS NOT NULL
  AND r."archivedAt" IS NULL
  AND EXISTS (
    SELECT 1 FROM "RolePermission" rp
    JOIN "Permission" mo ON mo.id = rp."permissionId"
    WHERE rp."roleId" = r.id AND mo."resource" = 'organization' AND mo."action" = 'manage-owners'
  )
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
