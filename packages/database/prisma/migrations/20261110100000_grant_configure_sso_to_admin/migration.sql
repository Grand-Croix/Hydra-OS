INSERT INTO "Permission" ("id", "resource", "action", "description", "createdAt")
VALUES (gen_random_uuid(), 'organization', 'configure-sso', 'Configure organization single sign-on', now())
ON CONFLICT ("resource", "action") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT gen_random_uuid(), r.id, p.id
FROM "OrganizationMemberRole" r
CROSS JOIN "Permission" p
WHERE p."resource" = 'organization' AND p."action" = 'configure-sso'
  AND r."isSystem" = true AND r."organizationId" IS NULL
  AND r."archivedAt" IS NULL
  AND r."slug" = 'admin'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
