import { LIVE_OS_SLUGS } from '@repo/utils';
import { z } from 'zod';

export const LiveOsSlugSchema = z
  .enum(LIVE_OS_SLUGS)
  .describe('A live OS layer: `brokkr-live` (full image) or `brokkr-live-light`');

export const LiveOsOptionSchema = z.object({
  slug: LiveOsSlugSchema,
  name: z.string().describe('Layer name from the layer manifest'),
});
export type LiveOsOption = z.infer<typeof LiveOsOptionSchema>;

export const ZoneLiveOsSchema = z.object({
  liveOs: LiveOsSlugSchema.nullable().describe("The zone's own live OS; null means the platform default"),
  platformDefault: LiveOsSlugSchema.describe('Live OS the platform default resolves to'),
  options: z.array(LiveOsOptionSchema).describe('Live OS layers present in the layer catalog'),
});
export type ZoneLiveOs = z.infer<typeof ZoneLiveOsSchema>;

export const UpdateZoneLiveOsSchema = z.object({
  liveOs: LiveOsSlugSchema.nullable().describe('New zone live OS; null returns the zone to the platform default'),
});
export type UpdateZoneLiveOs = z.infer<typeof UpdateZoneLiveOsSchema>;

export const PlatformLiveOsSchema = z.object({
  defaultLiveOs: LiveOsSlugSchema.nullable().describe('Live OS the platform setting names; null when unset'),
  effective: LiveOsSlugSchema.describe('Live OS that zones without their own setting boot'),
  options: z.array(LiveOsOptionSchema).describe('Live OS layers present in the layer catalog'),
});
export type PlatformLiveOs = z.infer<typeof PlatformLiveOsSchema>;

export const UpdatePlatformLiveOsSchema = z.object({
  liveOs: LiveOsSlugSchema.nullable().describe('New platform live OS; null returns to the built-in default'),
});
export type UpdatePlatformLiveOs = z.infer<typeof UpdatePlatformLiveOsSchema>;
