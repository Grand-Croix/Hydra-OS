// pins the hub geocoding wire schemas to the plugin-sdk geocoder contract, so a field that one side
// adds, drops or makes optional fails typecheck.
import type {
  GeocoderResolveRequest,
  GeocoderSearchRequest,
  GeocoderSuggestion,
  ResolvedAddress,
} from '@hydrahost/plugin-sdk';
import type {
  GeocodingResolvedAddress,
  GeocodingResolveQuery,
  GeocodingSuggestion,
  GeocodingSuggestionsQuery,
} from '@repo/api-client';
import { expectTypeOf, it } from 'vitest';

it('keeps the hub geocoding schemas equal to the plugin-sdk geocoder contract', () => {
  expectTypeOf<GeocodingSuggestion>().toEqualTypeOf<GeocoderSuggestion>();
  expectTypeOf<GeocodingResolvedAddress>().toEqualTypeOf<ResolvedAddress>();
  expectTypeOf<GeocodingSuggestionsQuery>().toEqualTypeOf<GeocoderSearchRequest>();
  expectTypeOf<GeocodingResolveQuery>().toEqualTypeOf<GeocoderResolveRequest>();
});
