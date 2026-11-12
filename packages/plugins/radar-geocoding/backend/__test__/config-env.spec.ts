import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RadarGeocodingConfigSchema } from '../../schemas';

const ENV_NAMES = ['RADAR_SECRET_KEY', 'RADAR_API_URL'];

describe('RadarGeocodingConfigSchema environment defaults', () => {
  beforeEach(() => {
    for (const name of ENV_NAMES) vi.stubEnv(name, undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads its settings from the environment when the file gives none', () => {
    vi.stubEnv('RADAR_SECRET_KEY', 'prj_test_sk_key');
    vi.stubEnv('RADAR_API_URL', 'https://radar.example.com');

    expect(RadarGeocodingConfigSchema.parse({})).toEqual({
      secretKey: 'prj_test_sk_key',
      apiUrl: 'https://radar.example.com',
    });
  });

  it("applies today's fallbacks when no variable is set", () => {
    const failingPaths = RadarGeocodingConfigSchema.safeParse({}).error?.issues.map((issue) => issue.path.join('.'));

    expect(failingPaths).toEqual(['secretKey']);
    expect(RadarGeocodingConfigSchema.parse({ secretKey: 'prj_test_sk_key' })).toEqual({
      secretKey: 'prj_test_sk_key',
      apiUrl: 'https://api.radar.io',
    });
  });
});
