import type { DcimRegion } from '@repo/api-client';

export function formatCentroid(region: Pick<DcimRegion, 'centroidLat' | 'centroidLng'>): string {
  return `${region.centroidLat.toFixed(4)}, ${region.centroidLng.toFixed(4)}`;
}

export function countVertices(boundary: DcimRegion['boundary']): number {
  return boundary.coordinates.reduce(
    (total, polygon) => total + polygon.reduce((ringTotal, ring) => ringTotal + ring.length, 0),
    0,
  );
}
