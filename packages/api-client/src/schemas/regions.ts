import { z } from 'zod';
import { PaginationQuerySchema, createPaginatedResponseSchema } from './pagination';
import { SlugSchema } from './slug';

const GeoJsonPositionSchema = z
  .array(z.number())
  .min(2)
  .describe('GeoJSON position: [longitude, latitude] (optional 3rd elevation element allowed)');

export const GeoJsonMultiPolygonSchema = z
  .object({
    type: z.literal('MultiPolygon').describe('GeoJSON geometry type — always "MultiPolygon"'),
    coordinates: z
      .array(z.array(z.array(GeoJsonPositionSchema)))
      .describe('Array of polygons; each polygon is an array of linear rings; each ring is an array of positions'),
  })
  .describe('Region boundary as a GeoJSON MultiPolygon geometry');

export type GeoJsonMultiPolygon = z.infer<typeof GeoJsonMultiPolygonSchema>;

// Writes must carry a usable shape; reads stay on GeoJsonMultiPolygonSchema so already-empty rows keep parsing.
export const RegionBoundaryInputSchema = GeoJsonMultiPolygonSchema.extend({
  coordinates: z
    .array(
      z
        .array(z.array(GeoJsonPositionSchema).min(4, 'Each boundary ring needs at least 4 positions'))
        .min(1, 'Each boundary polygon needs at least one linear ring'),
    )
    .min(1, 'Boundary needs at least one polygon')
    .describe(
      'Array of polygons; each polygon is an array of linear rings of at least 4 positions. At least one polygon is required',
    ),
}).describe('Region boundary accepted on writes — a non-empty GeoJSON MultiPolygon');

const RegionColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex value')
  .describe('Six-digit hex color, e.g. "#3b82f6"');

export const DcimRegionSchema = z.object({
  id: z.string().uuid().describe('Region UUID'),
  name: z.string().describe('Display name of the region (e.g. "North America")'),
  slug: z.string().describe('URL-friendly region identifier (e.g. "north-america")'),
  description: z.string().nullable().describe('Human-readable description of what the region covers'),
  color: z.string().nullable().describe('Hex color (e.g. "#3b82f6") for rendering the region on a map'),
  centroidLat: z.number().describe('Latitude of the region anchor/centroid, for label placement and fallback'),
  centroidLng: z.number().describe('Longitude of the region anchor/centroid, for label placement and fallback'),
  priority: z.number().int().describe('Tiebreak when boundaries overlap — lowest priority wins'),
  boundary: GeoJsonMultiPolygonSchema.describe('Custom geographic boundary used for assignment and map rendering'),
  zoneCount: z
    .number()
    .int()
    .nonnegative()
    .describe("Live zones assigned to this region, visible to the caller's organization"),
  createdAt: z.coerce.date().describe('Creation timestamp'),
  updatedAt: z.coerce.date().describe('Last update timestamp'),
});
export type DcimRegion = z.infer<typeof DcimRegionSchema>;

export const CreateRegionRequestSchema = z.object({
  name: z.string().trim().min(1).describe('Region display name'),
  slug: SlugSchema.nullable().optional().describe('Kebab-case slug; derived from the name when omitted or null'),
  description: z.string().trim().nullable().optional().describe('Region description'),
  color: RegionColorSchema.nullable().optional().describe('Hex color for map rendering, or null for the default'),
  centroidLat: z.number().min(-90).max(90).describe('Region anchor latitude from -90 to 90 degrees'),
  centroidLng: z.number().min(-180).max(180).describe('Region anchor longitude from -180 to 180 degrees'),
  priority: z.number().int().optional().describe('Overlap tiebreak (default 100; lowest wins)'),
  boundary: RegionBoundaryInputSchema.describe('Geographic boundary as a non-empty GeoJSON MultiPolygon'),
});
export type CreateRegionRequest = z.infer<typeof CreateRegionRequestSchema>;

export const UpdateRegionRequestSchema = CreateRegionRequestSchema.partial();
export type UpdateRegionRequest = z.infer<typeof UpdateRegionRequestSchema>;

export const RegionListQuerySchema = PaginationQuerySchema;
export type RegionListQuery = z.infer<typeof RegionListQuerySchema>;

export const RegionListResponseSchema = createPaginatedResponseSchema(DcimRegionSchema);
export type RegionListResponse = z.infer<typeof RegionListResponseSchema>;
