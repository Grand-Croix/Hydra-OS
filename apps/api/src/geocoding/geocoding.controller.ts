import { Controller } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { GeocodingService } from './geocoding.service';

@Controller()
export class GeocodingController {
  constructor(private readonly service: GeocodingService) {}

  @TsRestHandler(contract.getGeocodingStatus)
  status() {
    return tsRestHandler(contract.getGeocodingStatus, async () => ({
      status: 200,
      body: this.service.status(),
    }));
  }

  @TsRestHandler(contract.getGeocodingSuggestions)
  suggestions() {
    return tsRestHandler(contract.getGeocodingSuggestions, async ({ query }) => ({
      status: 200,
      body: await this.service.suggestions(query),
    }));
  }

  @TsRestHandler(contract.resolveGeocodingSuggestion)
  resolve() {
    return tsRestHandler(contract.resolveGeocodingSuggestion, async ({ query }) => ({
      status: 200,
      body: await this.service.resolve(query),
    }));
  }
}
