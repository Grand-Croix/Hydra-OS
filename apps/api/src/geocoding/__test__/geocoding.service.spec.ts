// proves the hub geocoder routes read the bound hydraos/geocoder/v1 provider and send only schema keys to the browser.
import type { GeocoderProvider } from '@hydrahost/plugin-sdk';
import { BadGatewayException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { type GeocoderBinding, GeocodingService } from '../geocoding.service';

const SESSION = 'session-1';

function serviceWith(geocoder: GeocoderProvider | undefined, warn = vi.fn()): GeocodingService {
  const binding: GeocoderBinding = {
    provider: () => (geocoder === undefined ? undefined : 'acme-geocoding'),
    get: () => geocoder,
  };
  return new GeocodingService(binding, { warn });
}

function oneStepGeocoder(): GeocoderProvider {
  return {
    async search() {
      return [
        {
          id: '1 Main St, Springfield, IL',
          label: '1 Main St, Springfield, IL',
          address: { addressLineOne: '1 Main St', city: 'Springfield', latitude: 39.8, longitude: -89.6 },
        },
      ];
    },
    async resolve() {
      return { timezone: 'America/Chicago' };
    },
  };
}

function twoStepGeocoder(): GeocoderProvider {
  return {
    async search() {
      return [{ id: 'place-1', label: '10 Downing St, London' }];
    },
    async resolve() {
      return {
        addressLineOne: '10 Downing Street',
        city: 'London',
        postalCode: 'SW1A 2AA',
        countryCode: 'GB',
        latitude: 51.5,
        longitude: -0.12,
        timezone: 'Europe/London',
      };
    },
  };
}

describe('GeocodingService', () => {
  it('reports no geocoder when nothing is bound', () => {
    expect(serviceWith(undefined).status()).toEqual({ available: false });
  });

  it('reports a geocoder when one is bound', () => {
    expect(serviceWith(oneStepGeocoder()).status()).toEqual({ available: true });
  });

  it('reports the attribution of the bound geocoder', () => {
    const geocoder: GeocoderProvider = { ...oneStepGeocoder(), attribution: 'Powered by Acme' };

    expect(serviceWith(geocoder).status()).toStrictEqual({ available: true, attribution: 'Powered by Acme' });
  });

  it('leaves out and logs an attribution that is not text', () => {
    const warn = vi.fn();
    const geocoder = Object.assign(oneStepGeocoder(), { attribution: { text: 'Powered by Acme' } });

    expect(serviceWith(geocoder, warn).status()).toStrictEqual({ available: true });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^geocoder acme-geocoding returned an attribution/));
  });

  it('leaves the attribution out when the bound geocoder has none', () => {
    expect(serviceWith(oneStepGeocoder()).status()).toStrictEqual({ available: true });
  });

  it('answers 404 for a search when nothing is bound', async () => {
    await expect(serviceWith(undefined).suggestions({ query: '1 Main', sessionToken: SESSION })).rejects.toThrow(
      new NotFoundException('No geocoder is bound'),
    );
  });

  it('answers 404 for a resolve when nothing is bound', async () => {
    await expect(serviceWith(undefined).resolve({ suggestionId: 'place-1', sessionToken: SESSION })).rejects.toThrow(
      new NotFoundException('No geocoder is bound'),
    );
  });

  it('passes the address of a one-step geocoder through the search', async () => {
    await expect(serviceWith(oneStepGeocoder()).suggestions({ query: '1 Main', sessionToken: SESSION })).resolves.toEqual(
      [
        {
          id: '1 Main St, Springfield, IL',
          label: '1 Main St, Springfield, IL',
          address: { addressLineOne: '1 Main St', city: 'Springfield', latitude: 39.8, longitude: -89.6 },
        },
      ],
    );
  });

  it('returns the timezone of a one-step geocoder on resolve', async () => {
    await expect(
      serviceWith(oneStepGeocoder()).resolve({ suggestionId: '1 Main St, Springfield, IL', sessionToken: SESSION }),
    ).resolves.toEqual({ timezone: 'America/Chicago' });
  });

  it('returns suggestions without an address from a two-step geocoder', async () => {
    await expect(serviceWith(twoStepGeocoder()).suggestions({ query: '10 Down', sessionToken: SESSION })).resolves.toEqual(
      [{ id: 'place-1', label: '10 Downing St, London' }],
    );
  });

  it('forwards the pick and its session token to a two-step resolve', async () => {
    const geocoder = twoStepGeocoder();
    const resolve = vi.spyOn(geocoder, 'resolve');

    const address = await serviceWith(geocoder).resolve({ suggestionId: 'place-1', sessionToken: SESSION });

    expect(resolve).toHaveBeenCalledWith({ suggestionId: 'place-1', sessionToken: SESSION });
    expect(address).toMatchObject({ city: 'London', timezone: 'Europe/London' });
  });

  it('sends only the schema keys to the browser', async () => {
    const leakedAddress = { city: 'Springfield', token: 'settings-secret' };
    const leakedSuggestion = { id: 'a', label: 'A', apiKey: 'settings-secret', address: leakedAddress };
    const leaky: GeocoderProvider = {
      async search() {
        return [leakedSuggestion];
      },
      async resolve() {
        return leakedAddress;
      },
    };
    const service = serviceWith(leaky);

    const body = JSON.stringify([
      await service.suggestions({ query: 'a', sessionToken: SESSION }),
      await service.resolve({ suggestionId: 'a', sessionToken: SESSION }),
    ]);

    expect(body).not.toContain('settings-secret');
    expect(body).not.toContain('apiKey');
  });

  it('answers 502 when the geocoder returns a suggestion id longer than 512 characters', async () => {
    const geocoder: GeocoderProvider = {
      async search() {
        return [{ id: 'x'.repeat(513), label: 'X' }];
      },
      async resolve() {
        return {};
      },
    };

    await expect(serviceWith(geocoder).suggestions({ query: 'x', sessionToken: SESSION })).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('logs the bound provider and the failing field when the geocoder response fails the schema', async () => {
    const warn = vi.fn();
    const geocoder: GeocoderProvider = {
      async search() {
        return [];
      },
      async resolve() {
        return { latitude: 91 };
      },
    };

    await expect(
      serviceWith(geocoder, warn).resolve({ suggestionId: 'a', sessionToken: SESSION }),
    ).rejects.toBeInstanceOf(BadGatewayException);

    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^geocoder acme-geocoding returned .*latitude: /));
  });

  it('lets a registry error for an unattached provider reach the caller instead of a 404', async () => {
    const unattached = new Error('"hydraos/geocoder/v1" is bound to acme-geocoding, but its implementation is not attached');
    const binding: GeocoderBinding = {
      provider: () => 'acme-geocoding',
      get: () => {
        throw unattached;
      },
    };
    const service = new GeocodingService(binding, { warn: vi.fn() });

    await expect(service.suggestions({ query: 'a', sessionToken: SESSION })).rejects.toBe(unattached);
    await expect(service.resolve({ suggestionId: 'a', sessionToken: SESSION })).rejects.toBe(unattached);
  });
});
