-- AlterTable: the agent-reported egress interface toward the hub, protected during network applies
ALTER TABLE "Device" ADD COLUMN "hubPathInterface" TEXT;
