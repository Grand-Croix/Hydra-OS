import { Module } from '@nestjs/common';
import { LoggerModule } from 'src/logger/logger.module';
import { ColocationsController } from './colocations.controller';
import { ColocationsService } from './colocations.service';
import { FacilitiesController } from './facilities.controller';
import { FacilitiesService } from './facilities.service';

@Module({
  imports: [LoggerModule.forRoot()],
  controllers: [FacilitiesController, ColocationsController],
  providers: [FacilitiesService, ColocationsService],
})
export class FacilitiesModule {}
