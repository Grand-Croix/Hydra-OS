// HydraConnectConfigSchema: the env defaults of an on-by-default plugin, and the parse failures that fail its boot.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HYDRA_CONNECT_PROD_URL, HydraConnectConfigSchema } from '../../schemas';

const ENV_NAMES = ['HYDRA_CONNECT_URL', 'HYDRA_CONNECT_ENABLED', 'BROKKR_SANDBOX'];

function failingPaths(input: unknown): string[] | undefined {
  return HydraConnectConfigSchema.safeParse(input).error?.issues.map((issue) => issue.path.join('.'));
}

describe('HydraConnectConfigSchema', () => {
  beforeEach(() => {
    for (const name of ENV_NAMES) vi.stubEnv(name, undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('parses with no env at all: prod url, enabled', () => {
    expect(HydraConnectConfigSchema.parse({})).toEqual({ url: HYDRA_CONNECT_PROD_URL, enabled: true });
  });

  it('treats an empty HYDRA_CONNECT_URL as unset', () => {
    vi.stubEnv('HYDRA_CONNECT_URL', '');

    expect(HydraConnectConfigSchema.parse({}).url).toBe(HYDRA_CONNECT_PROD_URL);
  });

  it('reads every setting from the environment', () => {
    vi.stubEnv('HYDRA_CONNECT_URL', 'https://connect.example.com/');
    vi.stubEnv('HYDRA_CONNECT_ENABLED', 'true');

    expect(HydraConnectConfigSchema.parse({})).toEqual({ url: 'https://connect.example.com', enabled: true });
  });

  it('defaults to enabled and trims trailing slashes from the url', () => {
    expect(HydraConnectConfigSchema.parse({ url: 'http://connect.local:8080/api//' })).toEqual({
      url: 'http://connect.local:8080/api',
      enabled: true,
    });
  });

  it('parses enabled=false as dormant rather than failing', () => {
    vi.stubEnv('HYDRA_CONNECT_ENABLED', 'false');

    expect(HydraConnectConfigSchema.parse({})).toMatchObject({ url: HYDRA_CONNECT_PROD_URL, enabled: false });
    expect(HydraConnectConfigSchema.parse({ enabled: false }).enabled).toBe(false);
  });

  it('is always off in a sandbox, even when enabled is set', () => {
    vi.stubEnv('BROKKR_SANDBOX', 'true');
    vi.stubEnv('HYDRA_CONNECT_ENABLED', 'true');

    expect(HydraConnectConfigSchema.parse({}).enabled).toBe(false);
    expect(HydraConnectConfigSchema.parse({ enabled: true }).enabled).toBe(false);
  });

  it('rejects a url that is not http(s)', () => {
    expect(failingPaths({ url: 'ftp://connect.example.com' })).toEqual(['url']);
    expect(failingPaths({ url: 'not a url' })).toEqual(['url']);
    expect(failingPaths({ url: '' })).toEqual(['url']);
  });

  it('ignores the removed claimToken and grants settings', () => {
    expect(HydraConnectConfigSchema.parse({ claimToken: 'hct_x', grants: ['hydra-connect:inventory'] })).toEqual({
      url: HYDRA_CONNECT_PROD_URL,
      enabled: true,
    });
  });
});
