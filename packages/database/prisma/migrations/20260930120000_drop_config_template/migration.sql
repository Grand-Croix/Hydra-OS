-- ConfigTemplate is dead in boss: nothing creates, reads or deletes rows, and
-- no runtime path uses template content. Converges with brokkr-app's
-- 20260904120000_drop_config_template.
--
-- Pre-deploy check (all three must be 0, or the data is lost):
--   SELECT count(*) FROM "ConfigTemplate";
--   SELECT count(*) FROM "Device" WHERE "configTemplateId" IS NOT NULL;
--   SELECT count(*) FROM "Server" WHERE "configTemplateId" IS NOT NULL;

ALTER TABLE "Device" DROP CONSTRAINT IF EXISTS "Device_configTemplateId_fkey";
ALTER TABLE "Server" DROP CONSTRAINT IF EXISTS "Server_configTemplateId_fkey";

ALTER TABLE "Device" DROP COLUMN "configTemplateId";
ALTER TABLE "Server" DROP COLUMN "configTemplateId";

DROP TABLE "ConfigTemplate";

DROP TYPE "ConfigTemplateKind";
DROP TYPE "ConfigTemplatePurpose";
