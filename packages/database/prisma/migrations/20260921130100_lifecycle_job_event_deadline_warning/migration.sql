-- AlterTable
ALTER TABLE "LifecycleJobEvent" ADD COLUMN "deadlineAt" TIMESTAMP(3);
ALTER TABLE "LifecycleJobEvent" ADD COLUMN "warning" JSONB;
