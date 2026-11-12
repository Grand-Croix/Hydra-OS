import { Module } from '@nestjs/common';
import { DeviceModelController } from './device-model.controller';
import { DeviceModelService } from './device-model.service';

@Module({
  controllers: [DeviceModelController],
  providers: [DeviceModelService],
})
export class DeviceModelModule {}
