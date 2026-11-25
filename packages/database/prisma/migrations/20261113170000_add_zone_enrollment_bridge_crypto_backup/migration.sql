-- AlterTable
ALTER TABLE "ZoneEnrollment" ADD COLUMN     "bridgeCryptoBlob" TEXT,
ADD COLUMN     "bridgeCryptoBlobCapturedAt" TIMESTAMP(3);
