import { provideContract } from '@hydrahost/plugin-sdk';
import { Module } from '@nestjs/common';

import { RadarGeocodingService } from './radar-geocoding.service';

@Module({
  providers: [RadarGeocodingService, provideContract('hydraos/geocoder/v1', RadarGeocodingService)],
})
export class RadarGeocodingModule {}
