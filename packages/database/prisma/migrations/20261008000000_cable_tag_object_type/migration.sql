-- AlterEnum
ALTER TYPE "TagObjectType" ADD VALUE IF NOT EXISTS 'CABLE';

-- Legacy imports stored blank labels as ''; NULL keeps unlabeled cables after labeled ones in the label sort.
UPDATE "Cable" SET "label" = NULL WHERE btrim("label") = '';
