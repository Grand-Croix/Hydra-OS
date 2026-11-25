-- CreateEnum
CREATE TYPE "UserKind" AS ENUM ('Human', 'Service');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "kind" "UserKind" NOT NULL DEFAULT 'Human';
