-- AlterEnum
ALTER TYPE "DeviceTestType" ADD VALUE IF NOT EXISTS 'Inference';

-- AlterEnum
ALTER TYPE "JobType" ADD VALUE IF NOT EXISTS 'InferenceBenchmarks';
