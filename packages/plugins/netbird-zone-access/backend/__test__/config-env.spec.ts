import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NetbirdZoneAccessConfigSchema } from '../../schemas';

const ENV_NAMES = [
  'NETBIRD_API_TOKEN',
  'NETBIRD_API_URL',
  'NETBIRD_GROUP_BRIDGES',
  'NETBIRD_GROUP_SUPPORT',
  'NETBIRD_GROUP_HOSTS',
  'NETBIRD_GROUP_HYDRA_ADMINS',
];

describe('NetbirdZoneAccessConfigSchema environment defaults', () => {
  beforeEach(() => {
    for (const name of ENV_NAMES) vi.stubEnv(name, undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads its settings from the environment when the file gives none', () => {
    vi.stubEnv('NETBIRD_API_TOKEN', 'nbp_token');
    vi.stubEnv('NETBIRD_API_URL', 'https://netbird.example.com');
    vi.stubEnv('NETBIRD_GROUP_BRIDGES', 'Bridges');
    vi.stubEnv('NETBIRD_GROUP_SUPPORT', 'Support');
    vi.stubEnv('NETBIRD_GROUP_HOSTS', 'Hosts');
    vi.stubEnv('NETBIRD_GROUP_HYDRA_ADMINS', 'Admins');

    expect(NetbirdZoneAccessConfigSchema.parse({})).toEqual({
      apiBaseUrl: 'https://netbird.example.com',
      apiToken: 'nbp_token',
      sharedGroupBridges: 'Bridges',
      sharedGroupSupport: 'Support',
      sharedGroupHosts: 'Hosts',
      sharedGroupHydraAdmins: 'Admins',
    });
  });

  it("applies today's fallbacks when no variable is set", () => {
    const failingPaths = NetbirdZoneAccessConfigSchema.safeParse({}).error?.issues.map((issue) =>
      issue.path.join('.'),
    );

    expect(failingPaths).toEqual(['apiToken']);
    expect(NetbirdZoneAccessConfigSchema.parse({ apiToken: 'nbp_token' })).toEqual({
      apiBaseUrl: 'https://api.netbird.io',
      apiToken: 'nbp_token',
      sharedGroupBridges: 'Brokkr Bridges',
      sharedGroupSupport: 'Support Agents,support',
      sharedGroupHosts: 'Marketplace Hosts',
      sharedGroupHydraAdmins: 'Hydra-Admins',
    });
  });
});
