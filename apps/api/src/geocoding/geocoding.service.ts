import type { GeocoderProvider } from '@hydrahost/plugin-sdk';
import { BadGatewayException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  type GeocodingResolvedAddress,
  GeocodingResolvedAddressSchema,
  type GeocodingResolveQuery,
  type GeocodingStatus,
  GeocodingStatusSchema,
  type GeocodingSuggestion,
  type GeocodingSuggestionsQuery,
  GeocodingSuggestionsResponseSchema,
} from '@repo/api-client';
import { Logger } from 'src/common/decorators/logger.decorator';
import type { LoggerService } from 'src/logger/logger.service';
import { HOST_CONTRACT_REGISTRY } from 'src/plugin-host/host-contract-registry';
import type { z } from 'zod';

const GEOCODER = 'hydraos/geocoder/v1';

/** The part of the host contract registry that this service reads. */
export interface GeocoderBinding {
  provider(id: typeof GEOCODER): string | undefined;
  get(id: typeof GEOCODER): GeocoderProvider | undefined;
}

@Injectable()
export class GeocodingService {
  constructor(
    @Inject(HOST_CONTRACT_REGISTRY) private readonly contracts: GeocoderBinding,
    @Logger(GeocodingService.name) private readonly logger: Pick<LoggerService, 'warn'>,
  ) {}

  status(): GeocodingStatus {
    if (this.contracts.provider(GEOCODER) === undefined) return { available: false };
    const attribution = this.contracts.get(GEOCODER)?.attribution;
    if (attribution === undefined) return { available: true };
    const parsed = GeocodingStatusSchema.safeParse({ available: true, attribution });
    if (parsed.success) return parsed.data;
    this.logger.warn(
      `geocoder ${this.contracts.provider(GEOCODER) ?? '(none)'} returned an attribution that is not text; the status leaves it out`,
    );
    return { available: true };
  }

  async suggestions(query: GeocodingSuggestionsQuery): Promise<GeocodingSuggestion[]> {
    const found = await this.geocoder().search({ query: query.query, sessionToken: query.sessionToken });
    return this.parseGeocoderOutput(GeocodingSuggestionsResponseSchema, found);
  }

  async resolve(query: GeocodingResolveQuery): Promise<GeocodingResolvedAddress> {
    const address = await this.geocoder().resolve({
      suggestionId: query.suggestionId,
      sessionToken: query.sessionToken,
    });
    return this.parseGeocoderOutput(GeocodingResolvedAddressSchema, address);
  }

  // get() throws when the bound provider never attached; that error must reach the caller, not a 404
  private geocoder(): GeocoderProvider {
    const geocoder = this.contracts.get(GEOCODER);
    if (geocoder === undefined) throw new NotFoundException('No geocoder is bound');
    return geocoder;
  }

  // zod drops unknown keys, so a provider cannot pass its own fields, such as a settings value, to the browser
  private parseGeocoderOutput<T>(schema: z.ZodType<T>, value: unknown): T {
    const parsed = schema.safeParse(value);
    if (parsed.success) return parsed.data;
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
    this.logger.warn(
      `geocoder ${this.contracts.provider(GEOCODER) ?? '(none)'} returned an unexpected response: ${issues.join('; ')}`,
    );
    throw new BadGatewayException('The geocoder returned an unexpected response');
  }
}
