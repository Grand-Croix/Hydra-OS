import {
  getPluginConfigToken,
  type GeocoderProvider,
  type GeocoderResolveRequest,
  type GeocoderSearchRequest,
  type GeocoderSuggestion,
  type ResolvedAddress,
} from '@hydrahost/plugin-sdk';
import { BadGatewayException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';

import { AddressSuggestion, RadarGeocodingConfig } from '../schemas';

const RADAR_CONFIG_TOKEN = getPluginConfigToken('radar-geocoding');

const MAX_SUGGESTION_ID = 512;

const RadarAddressSchema = z
  .object({
    formattedAddress: z.string().optional(),
    addressLabel: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    stateCode: z.string().optional(),
    postalCode: z.string().optional(),
    country: z.string().optional(),
    countryCode: z.string().optional(),
    latitude: z.number().optional(),
    longitude: z.number().optional(),
    timeZone: z.object({ id: z.string().optional() }).passthrough().optional(),
  })
  .passthrough();

const RadarResponseSchema = z.object({ addresses: z.array(RadarAddressSchema).optional() }).passthrough();

@Injectable()
export class RadarGeocodingService implements GeocoderProvider {
  constructor(@Inject(RADAR_CONFIG_TOKEN) private readonly config: RadarGeocodingConfig) {}

  async search(request: GeocoderSearchRequest): Promise<GeocoderSuggestion[]> {
    const suggestions: GeocoderSuggestion[] = [];
    for (const match of await this.autocomplete(request.query)) {
      const label = suggestionLabel(match);
      // the label is also the id that resolve() forward-geocodes for the timezone
      if (label === '' || label.length > MAX_SUGGESTION_ID) continue;
      suggestions.push({ id: label, label, address: addressOf(match) });
    }
    return suggestions;
  }

  async resolve(request: GeocoderResolveRequest): Promise<ResolvedAddress> {
    return { timezone: await this.timezone(request.suggestionId) };
  }

  async autocomplete(query: string): Promise<AddressSuggestion[]> {
    const data = await this.call('/v1/search/autocomplete', { query, limit: '8' });
    const suggestions: AddressSuggestion[] = [];
    for (const a of data.addresses ?? []) {
      if (a.latitude === undefined || a.longitude === undefined) continue;
      suggestions.push({
        formattedAddress: a.formattedAddress ?? '',
        addressLineOne: a.addressLabel ?? a.formattedAddress ?? '',
        city: a.city ?? '',
        stateOrProvince: a.stateCode ?? a.state ?? '',
        postalCode: a.postalCode ?? '',
        country: a.country ?? '',
        countryCode: a.countryCode ?? '',
        latitude: a.latitude,
        longitude: a.longitude,
      });
    }
    return suggestions;
  }

  async timezone(query: string): Promise<string> {
    const data = await this.call('/v1/geocode/forward', { query });
    const timezone = data.addresses?.[0]?.timeZone?.id;
    if (!timezone) throw new NotFoundException('No timezone found for the given address');
    return timezone;
  }

  private async call(path: string, params: Record<string, string>): Promise<z.infer<typeof RadarResponseSchema>> {
    const url = new URL(`${this.config.apiUrl}${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

    let response: Response;
    try {
      response = await fetch(url, { headers: { Authorization: this.config.secretKey } });
    } catch {
      throw new BadGatewayException('Radar request failed');
    }
    if (!response.ok) throw new BadGatewayException(`Radar returned ${response.status}`);
    try {
      return RadarResponseSchema.parse(await response.json());
    } catch {
      throw new BadGatewayException('Radar returned an unexpected response');
    }
  }
}

// Radar can return a blank formattedAddress on a valid match, so the label falls back to the address parts
function suggestionLabel(match: AddressSuggestion): string {
  return (
    match.formattedAddress.trim() ||
    match.addressLineOne.trim() ||
    [match.city, match.stateOrProvince, match.postalCode, match.country].filter(Boolean).join(', ').trim()
  );
}

function addressOf(match: AddressSuggestion): ResolvedAddress {
  const address: ResolvedAddress = { latitude: match.latitude, longitude: match.longitude };
  if (match.addressLineOne) address.addressLineOne = match.addressLineOne;
  if (match.city) address.city = match.city;
  if (match.stateOrProvince) address.stateOrProvince = match.stateOrProvince;
  if (match.postalCode) address.postalCode = match.postalCode;
  if (match.countryCode) address.countryCode = match.countryCode;
  return address;
}
