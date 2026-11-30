import { afterEach } from 'vitest';

import { localEnv } from '../local-env';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('localEnv', () => {
  it('reads the LOCAL_HYDRAOS_ name first', () => {
    vi.stubEnv('LOCAL_HYDRAOS_ROOT', '/new');
    vi.stubEnv('LOCAL_BROKKR_ROOT', '/old');
    expect(localEnv('ROOT')).toBe('/new');
  });

  it('keeps a LOCAL_BROKKR_ override from an older shell working', () => {
    vi.stubEnv('LOCAL_HYDRAOS_ROOT', '');
    vi.stubEnv('LOCAL_BROKKR_ROOT', '/old');
    expect(localEnv('ROOT')).toBe('/old');
  });

  it('is undefined when neither name is set', () => {
    vi.stubEnv('LOCAL_HYDRAOS_ROOT', '');
    vi.stubEnv('LOCAL_BROKKR_ROOT', '');
    expect(localEnv('ROOT')).toBeUndefined();
  });
});
