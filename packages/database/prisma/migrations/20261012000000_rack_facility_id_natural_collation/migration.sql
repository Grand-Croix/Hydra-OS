-- Facility IDs are DC floor numbers ("9", "15"); sort them by value like rack names.
ALTER TABLE "Rack" ALTER COLUMN "facilityId" TYPE TEXT COLLATE "natural";
