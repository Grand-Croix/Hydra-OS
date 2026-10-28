-- ICU numeric collation: digit runs compare by value, so swp2 < swp10 and P2.0 < P10.0.
-- Deterministic, so equality and the unique indexes on these columns are unchanged.
CREATE COLLATION IF NOT EXISTS "natural" (provider = icu, locale = 'und-u-kn-true');

ALTER TABLE "Interface" ALTER COLUMN "name" TYPE TEXT COLLATE "natural";
ALTER TABLE "ConsolePort" ALTER COLUMN "name" TYPE TEXT COLLATE "natural";
ALTER TABLE "ConsoleServerPort" ALTER COLUMN "name" TYPE TEXT COLLATE "natural";
ALTER TABLE "PowerPort" ALTER COLUMN "name" TYPE TEXT COLLATE "natural";
ALTER TABLE "PowerOutlet" ALTER COLUMN "name" TYPE TEXT COLLATE "natural";
ALTER TABLE "FrontPort" ALTER COLUMN "name" TYPE TEXT COLLATE "natural";
ALTER TABLE "RearPort" ALTER COLUMN "name" TYPE TEXT COLLATE "natural";
ALTER TABLE "Rack" ALTER COLUMN "name" TYPE TEXT COLLATE "natural";
ALTER TABLE "DcimRackRole" ALTER COLUMN "name" TYPE TEXT COLLATE "natural";
ALTER TABLE "Device" ALTER COLUMN "name" TYPE TEXT COLLATE "natural";
ALTER TABLE "Cable" ALTER COLUMN "label" TYPE TEXT COLLATE "natural";

-- ALTER TYPE drops the column statistics; refresh them on the two large tables.
ANALYZE "Interface";
ANALYZE "Device";
