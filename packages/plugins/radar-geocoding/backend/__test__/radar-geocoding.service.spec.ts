import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RadarGeocodingConfig } from '../../schemas';
import { RadarGeocodingService } from '../radar-geocoding.service';

const config: RadarGeocodingConfig = {
  secretKey: 'prj_test_sk_key',
  apiUrl: 'https://radar.example.test',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('RadarGeocodingService.search', () => {
  it('searches radar autocomplete and uses the label as the suggestion id', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        addresses: [
          {
            formattedAddress: '1 Main St, Springfield, IL 62701, USA',
            addressLabel: '1 Main St',
            city: 'Springfield',
            stateCode: 'IL',
            postalCode: '62701',
            country: 'United States',
            countryCode: 'US',
            latitude: 39.8,
            longitude: -89.6,
          },
          { formattedAddress: 'a match with no coordinates' },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const service = new RadarGeocodingService(config);
    await expect(service.search({ query: '1 Main', sessionToken: 'ignored' })).resolves.toEqual([
      {
        id: '1 Main St, Springfield, IL 62701, USA',
        label: '1 Main St, Springfield, IL 62701, USA',
        address: {
          addressLineOne: '1 Main St',
          city: 'Springfield',
          stateOrProvince: 'IL',
          postalCode: '62701',
          countryCode: 'US',
          latitude: 39.8,
          longitude: -89.6,
        },
      },
    ]);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://radar.example.test/v1/search/autocomplete?query=1+Main&limit=8');
    expect(init.headers.Authorization).toBe('prj_test_sk_key');
  });

  it('falls back to the address parts when radar sends no formatted address', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          addresses: [{ city: 'Springfield', stateCode: 'IL', country: 'United States', latitude: 1, longitude: 2 }],
        }),
      ),
    );

    const service = new RadarGeocodingService(config);
    await expect(service.search({ query: 'Springfield', sessionToken: 'ignored' })).resolves.toEqual([
      {
        id: 'Springfield, IL, United States',
        label: 'Springfield, IL, United States',
        address: { city: 'Springfield', stateOrProvince: 'IL', latitude: 1, longitude: 2 },
      },
    ]);
  });

  it('drops a match whose label is longer than 512 characters', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ addresses: [{ formattedAddress: 'x'.repeat(513), latitude: 1, longitude: 2 }] }),
      ),
    );

    const service = new RadarGeocodingService(config);
    await expect(service.search({ query: 'xxx', sessionToken: 'ignored' })).resolves.toEqual([]);
  });
});

describe('RadarGeocodingService.resolve', () => {
  it('resolves a pick to the timezone of its forward geocode', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ addresses: [{ timeZone: { id: 'America/Chicago' } }] }));
    vi.stubGlobal('fetch', fetchMock);

    const service = new RadarGeocodingService(config);
    await expect(service.resolve({ suggestionId: '1 Main St, Springfield', sessionToken: 'ignored' })).resolves.toEqual({
      timezone: 'America/Chicago',
    });

    const [url] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://radar.example.test/v1/geocode/forward?query=1+Main+St%2C+Springfield');
  });
});
