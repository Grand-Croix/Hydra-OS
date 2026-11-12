-- DropForeignKey
ALTER TABLE "Device" DROP CONSTRAINT "Device_deviceModelId_fkey";

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_deviceModelId_fkey" FOREIGN KEY ("deviceModelId") REFERENCES "DeviceModel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
