import type { ResolvedAddress } from './slots';

/** @experimental */
export interface GeocoderSearchRequest {
  query: string;
  /** Groups the calls of one address pick. The host makes a new token after each pick. URL-safe, at most 36 characters. */
  sessionToken: string;
}

/** @experimental */
export interface GeocoderSuggestion {
  /** Opaque to the host. The provider gets it back in resolve(). At most 512 characters. */
  id: string;
  label: string;
  /** Set when the search step already returns the full address. The host applies it at once. */
  address?: ResolvedAddress;
}

/** @experimental */
export interface GeocoderResolveRequest {
  suggestionId: string;
  sessionToken: string;
}

/** A hub-side geocoder. Provider keys stay on the server.
 * @experimental */
export interface GeocoderProvider {
  /** Credit that the host shows under the suggestions when a provider's terms require one. */
  readonly attribution?: string;
  search(request: GeocoderSearchRequest): Promise<readonly GeocoderSuggestion[]>;
  /** Returns the parts that the search step did not give, such as the timezone. The host writes only present keys. */
  resolve(request: GeocoderResolveRequest): Promise<ResolvedAddress>;
}
