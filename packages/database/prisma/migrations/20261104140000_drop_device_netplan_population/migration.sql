-- the single netplan engine derives everything from network relations, so the family pin has no reader
ALTER TABLE "Device" DROP COLUMN "netplanPopulation";

DROP TYPE "NetplanPopulation";
