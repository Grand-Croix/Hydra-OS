-- AlterTable
ALTER TABLE "Vlan" ADD COLUMN "tagBridges" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "tagServers" BOOLEAN NOT NULL DEFAULT true;

-- prod VLANs whose servers sit on access ports while the bridge trunks them
UPDATE "Vlan" SET "tagServers" = false WHERE id IN (
  '22de3f84-46a6-4fab-9431-1f3ae03959c7',
  '2d446916-89ee-4869-bc7b-4fb106b5bb33',
  'df05df0d-e238-42f2-af7b-4aa61e5eec69',
  '5eeea43c-ffda-481e-b429-5e414b50b479',
  'b805ba92-4b7e-436d-9510-b3f981eef5a5',
  '52f80a88-740e-4c80-b74b-73ea8805d196'
);

-- prod VLANs whose bridges sit on access ports
UPDATE "Vlan" SET "tagBridges" = false WHERE id IN (
  'd68b3344-d03f-4a37-92a3-4642a4d86656',
  '73116277-ebc5-412f-adbd-895f2654ad88',
  '756cd3ff-ef69-4e66-8fe5-2a7afebbf5f8'
);

-- AlterTable
ALTER TABLE "Interface" DROP COLUMN "untagged";
