import { GeoJsonMultiPolygonSchema, type GeoJsonMultiPolygon } from '@repo/api-client';
import { z } from 'zod';

const EMPTY_BOUNDARY_JSON = JSON.stringify({ type: 'MultiPolygon', coordinates: [] }, null, 2);

export const regionFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  slug: z
    .string()
    .trim()
    .refine((value) => value === '' || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value), {
      message: 'Slug must use lowercase letters, numbers, and single hyphens',
    }),
  description: z.string(),
  color: z.string(),
  priority: z.string().trim().min(1, 'Priority is required'),
  centroidLat: z.string().trim().min(1, 'Centroid latitude is required'),
  centroidLng: z.string().trim().min(1, 'Centroid longitude is required'),
  boundaryJson: z.string().min(1, 'Boundary JSON is required'),
});

export type RegionFormData = z.infer<typeof regionFormSchema>;

export const REGION_FORM_DEFAULTS: RegionFormData = {
  name: '',
  slug: '',
  description: '',
  color: '',
  priority: '100',
  centroidLat: '0',
  centroidLng: '0',
  boundaryJson: EMPTY_BOUNDARY_JSON,
};

export function parseRegionFormNumbers(data: RegionFormData): {
  priority: number;
  centroidLat: number;
  centroidLng: number;
} {
  const priority = Number(data.priority);
  const centroidLat = Number(data.centroidLat);
  const centroidLng = Number(data.centroidLng);
  if (!Number.isInteger(priority)) throw new Error('Priority must be an integer');
  if (!Number.isFinite(centroidLat) || !Number.isFinite(centroidLng)) {
    throw new Error('Centroid latitude and longitude must be numbers');
  }
  if (centroidLat < -90 || centroidLat > 90 || centroidLng < -180 || centroidLng > 180) {
    throw new Error('Centroid latitude must be -90 to 90 and longitude must be -180 to 180');
  }
  return { priority, centroidLat, centroidLng };
}

export function parseRegionBoundaryJson(boundaryJson: string): GeoJsonMultiPolygon {
  let parsed: unknown;
  try {
    parsed = JSON.parse(boundaryJson);
  } catch {
    throw new Error('Boundary must be valid JSON');
  }
  const boundary = GeoJsonMultiPolygonSchema.safeParse(parsed);
  if (!boundary.success) throw new Error('Boundary must be a GeoJSON MultiPolygon');
  return boundary.data;
}
