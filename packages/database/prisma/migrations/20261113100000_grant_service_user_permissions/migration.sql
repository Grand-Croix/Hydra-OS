INSERT INTO "Permission" ("id", "resource", "action", "description", "createdAt")
VALUES
  (gen_random_uuid(), 'service-user', 'read', 'View service users', now()),
  (gen_random_uuid(), 'service-user', 'manage', 'Create and disable service users and mint and revoke their API keys', now())
ON CONFLICT ("resource", "action") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT gen_random_uuid(), r.id, p.id
FROM "OrganizationMemberRole" r
CROSS JOIN "Permission" p
WHERE p."resource" = 'service-user' AND p."action" IN ('read', 'manage')
  AND r."isSystem" = true AND r."organizationId" IS NULL
  AND r."archivedAt" IS NULL
  AND r."slug" = 'owner'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT gen_random_uuid(), r.id, p.id
FROM "OrganizationMemberRole" r
CROSS JOIN "Permission" p
WHERE p."resource" = 'service-user' AND p."action" IN ('read', 'manage')
  AND r."isSystem" = false AND r."organizationId" IS NOT NULL
  AND r."archivedAt" IS NULL
  AND EXISTS (
    SELECT 1 FROM "RolePermission" rp
    JOIN "Permission" mo ON mo.id = rp."permissionId"
    WHERE rp."roleId" = r.id AND mo."resource" = 'organization' AND mo."action" = 'manage-owners'
  )
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
