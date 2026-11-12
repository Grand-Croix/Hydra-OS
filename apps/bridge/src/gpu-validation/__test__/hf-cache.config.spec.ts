import { describe, expect, it } from 'vitest';

import { readHfCacheConfig } from '../hf-cache.config';

describe('readHfCacheConfig', () => {
  it('has no endpoint and no token when the environment sets neither', () => {
    expect(readHfCacheConfig({})).toEqual({ endpoint: null, token: null });
  });

  it('reads the endpoint and token from the environment', () => {
    expect(readHfCacheConfig({ HF_ENDPOINT: ' http://cache:1 ', HF_TOKEN: ' hf_x ' })).toEqual({
      endpoint: 'http://cache:1',
      token: 'hf_x',
    });
  });

  it('treats blank values as unset so the agent never receives an empty endpoint or token', () => {
    expect(readHfCacheConfig({ HF_ENDPOINT: '   ', HF_TOKEN: '' })).toEqual({ endpoint: null, token: null });
    expect(readHfCacheConfig({ HF_TOKEN: '   ' })).toEqual({ endpoint: null, token: null });
  });

  it('reads an endpoint without a token', () => {
    expect(readHfCacheConfig({ HF_ENDPOINT: 'http://cache:1' })).toEqual({ endpoint: 'http://cache:1', token: null });
  });
});
