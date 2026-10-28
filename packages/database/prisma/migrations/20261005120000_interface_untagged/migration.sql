-- AlterTable
ALTER TABLE "Interface" ADD COLUMN "untagged" BOOLEAN NOT NULL DEFAULT false;

-- an assigned untagged (access) VLAN means the port already untags that traffic
UPDATE "Interface" SET "untagged" = true WHERE "untaggedVlanId" IS NOT NULL;

-- DropForeignKey
ALTER TABLE "Interface" DROP CONSTRAINT "Interface_untaggedVlanId_fkey";

-- AlterTable
ALTER TABLE "Interface" DROP COLUMN "untaggedVlanId";
