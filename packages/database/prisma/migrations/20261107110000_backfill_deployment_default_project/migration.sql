-- Orphaned deployments (deploymentProjectId IS NULL) 500 the detail and rename endpoints. Give each one its
-- org default. Re-runnable, because GROUP BY emits at most one project per org, the NOT EXISTS skips orgs that
-- already have an active default, and the UPDATE only matches rows that are still NULL. ON CONFLICT stays in the
-- index-inferring form because unique_default_project_per_org is a partial index, not a named constraint.
INSERT INTO "DeploymentProject" ("id", "name", "isDefault", "organizationId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'Default Project', true, d."customerId", now(), now()
FROM "Deployment" d
WHERE d."deploymentProjectId" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "DeploymentProject" dp
    WHERE dp."organizationId" = d."customerId" AND dp."isDefault" = true AND dp."deletedAt" IS NULL
  )
GROUP BY d."customerId"
ON CONFLICT DO NOTHING;

UPDATE "Deployment" d
SET "deploymentProjectId" = dp."id"
FROM "DeploymentProject" dp
WHERE d."deploymentProjectId" IS NULL
  AND dp."organizationId" = d."customerId"
  AND dp."isDefault" = true
  AND dp."deletedAt" IS NULL;
