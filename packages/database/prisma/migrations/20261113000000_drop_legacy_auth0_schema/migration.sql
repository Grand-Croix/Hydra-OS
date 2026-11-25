-- Remove Auth0-era schema carried over from Thor (brokkr-app).
--
-- Drops:
--   OrganizationMembershipInvitation · Whitelist · Organization.auth0OrganizationId · User.auth0Id
--
-- OrganizationMembershipInvitation: superseded by "Invitation"; nothing reads it.
-- Thor ETL stops publishing it in brokkr-app!2253 (deploy first).
--
-- Organization.auth0OrganizationId, User.auth0Id: nothing reads either.
-- Until brokkr-app!2254 ships, the ETL still sends auth0Id; the consumer skips it.
--
-- Recovery path (no rollback: Valkyrie stamps valkyrie.schema and refuses
-- to rewind across a migration): point-in-time recovery from the database
-- backup taken before deploy is the only complete restore path. The data in
-- these tables/columns is not actively queried by the app, so missing values
-- are benign until restored.

-- DropForeignKey
ALTER TABLE "OrganizationMembershipInvitation" DROP CONSTRAINT IF EXISTS "OrganizationMembershipInvitation_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "OrganizationMembershipInvitation" DROP CONSTRAINT IF EXISTS "OrganizationMembershipInvitation_inviterId_fkey";

-- DropIndex
DROP INDEX IF EXISTS "User_auth0Id_key";

-- AlterTable
ALTER TABLE "Organization" DROP COLUMN IF EXISTS "auth0OrganizationId";

-- AlterTable
ALTER TABLE "User" DROP COLUMN IF EXISTS "auth0Id";

-- DropTable
DROP TABLE IF EXISTS "OrganizationMembershipInvitation";

-- DropTable
DROP TABLE IF EXISTS "Whitelist";
