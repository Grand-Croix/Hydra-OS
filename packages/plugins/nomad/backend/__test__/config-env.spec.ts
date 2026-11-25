import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NomadConfigSchema } from '../../schemas';

const ENV_NAMES = [
  'NOMAD_ADDR',
  'NOMAD_TOKEN',
  'NOMAD_NAMESPACE',
  'NOMAD_REGION',
  'NOMAD_HTTP_TIMEOUT_MS',
  'NOMAD_SKIP_VERIFY',
  'HYDRAOS_OPERATOR_ORG_ID',
];

const REQUIRED = { address: 'http://127.0.0.1:4646', token: 'nomad-secret' };

describe('NomadConfigSchema environment defaults', () => {
  beforeEach(() => {
    for (const name of ENV_NAMES) vi.stubEnv(name, undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads its settings from the environment when the file gives none', () => {
    vi.stubEnv('NOMAD_ADDR', 'http://127.0.0.1:4646');
    vi.stubEnv('NOMAD_TOKEN', 'nomad-secret');
    vi.stubEnv('NOMAD_NAMESPACE', 'brokkr');
    vi.stubEnv('NOMAD_REGION', 'global');
    vi.stubEnv('NOMAD_HTTP_TIMEOUT_MS', '5000');
    vi.stubEnv('NOMAD_SKIP_VERIFY', 'TRUE');
    vi.stubEnv('HYDRAOS_OPERATOR_ORG_ID', 'org-admin');

    expect(NomadConfigSchema.parse({})).toEqual({
      ...REQUIRED,
      namespace: 'brokkr',
      region: 'global',
      timeoutMs: 5000,
      tlsSkipVerify: true,
      adminOrganizationId: 'org-admin',
    });
  });

  it("applies today's fallbacks when no variable is set", () => {
    const failingPaths = NomadConfigSchema.safeParse({}).error?.issues.map((issue) => issue.path.join('.'));
    const parsed = NomadConfigSchema.parse(REQUIRED);

    expect(failingPaths).toEqual(['address', 'token']);
    expect(parsed).toEqual({
      ...REQUIRED,
      namespace: 'default',
      timeoutMs: 30_000,
      tlsSkipVerify: false,
      adminOrganizationId: '',
    });
    expect('region' in parsed).toBe(false);
  });

  it('treats an empty region in the settings as absent', () => {
    expect(NomadConfigSchema.parse({ ...REQUIRED, region: '' }).region).toBeUndefined();
  });

  it('falls back to a 30000 ms timeout when NOMAD_HTTP_TIMEOUT_MS is not a number', () => {
    vi.stubEnv('NOMAD_HTTP_TIMEOUT_MS', 'soon');

    expect(NomadConfigSchema.parse(REQUIRED).timeoutMs).toBe(30_000);
  });

  it('skips TLS verification when NOMAD_SKIP_VERIFY is 1', () => {
    vi.stubEnv('NOMAD_SKIP_VERIFY', '1');

    expect(NomadConfigSchema.parse(REQUIRED).tlsSkipVerify).toBe(true);
  });
});
