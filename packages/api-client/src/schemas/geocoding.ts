import { z } from 'zod';

export const GeocodingSessionTokenSchema = z
  .string()
  .min(1)
  .max(36)
  .regex(/^[A-Za-z0-9_-]+$/)
  .describe(
    'URL-safe token of at most 36 characters that groups the calls of one address pick. The client makes a new token after each pick.',
  );

export const GeocodingResolvedAddressSchema = z
  .object({
    addressLineOne: z.string().optional().describe('Street line of the address.'),
    addressLineTwo: z.string().optional().describe('Second address line, such as a suite or unit.'),
    city: z.string().optional().describe('City or locality.'),
    stateOrProvince: z.string().optional().describe('State or province code or name.'),
    postalCode: z.string().optional().describe('Postal or ZIP code.'),
    countryCode: z.string().optional().describe('ISO 3166-1 alpha-2 country code.'),
    latitude: z.number().min(-90).max(90).optional().describe('Latitude of the address.'),
    longitude: z.number().min(-180).max(180).optional().describe('Longitude of the address.'),
    timezone: z.string().optional().describe('IANA timezone identifier, such as America/New_York.'),
  })
  .describe('Address parts from the geocoder. The client writes only the keys that are present.');

export type GeocodingResolvedAddress = z.infer<typeof GeocodingResolvedAddressSchema>;

export const GeocodingSuggestionSchema = z
  .object({
    id: z.string().min(1).max(512).describe('Opaque suggestion id. The client sends it back to the resolve route.'),
    label: z.string().min(1).describe('Address text to show in the suggestion list.'),
    address: GeocodingResolvedAddressSchema.optional().describe(
      'Address parts that the search step already returns. The client applies them on a pick.',
    ),
  })
  .describe('One address suggestion from the bound geocoder.');

export type GeocodingSuggestion = z.infer<typeof GeocodingSuggestionSchema>;

export const GeocodingSuggestionsResponseSchema = z
  .array(GeocodingSuggestionSchema)
  .describe('Address suggestions for a partial query, best match first.');

export const GeocodingStatusSchema = z
  .object({
    available: z.boolean().describe('Whether a geocoder is bound on this hub.'),
    attribution: z
      .string()
      .optional()
      .describe('Credit that the client shows under the suggestions, when the bound geocoder requires one.'),
  })
  .describe('Whether the hub can serve address lookups.');

export type GeocodingStatus = z.infer<typeof GeocodingStatusSchema>;

export const GeocodingSuggestionsQuerySchema = z
  .object({
    query: z.string().min(1).describe('Partial address text to search for.'),
    sessionToken: GeocodingSessionTokenSchema,
  })
  .describe('Search query for address suggestions.');

export type GeocodingSuggestionsQuery = z.infer<typeof GeocodingSuggestionsQuerySchema>;

export const GeocodingResolveQuerySchema = z
  .object({
    suggestionId: z.string().min(1).max(512).describe('Id of the picked suggestion.'),
    sessionToken: GeocodingSessionTokenSchema,
  })
  .describe('The picked suggestion to resolve into address parts.');

export type GeocodingResolveQuery = z.infer<typeof GeocodingResolveQuerySchema>;
