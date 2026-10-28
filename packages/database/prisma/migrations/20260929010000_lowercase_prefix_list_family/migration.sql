-- The API lowercases `family` on write and filter; align rows written before that rule.
UPDATE "PrefixList" SET "family" = LOWER("family") WHERE "family" IS NOT NULL AND "family" <> LOWER("family");
