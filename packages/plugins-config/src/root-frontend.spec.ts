import { describe, expect, it } from 'vitest';

import { rootFrontendManifest } from './root-frontend.js';

describe('rootFrontendManifest', () => {
  it('returns a value with an id, a version and a frontend loader', () => {
    const manifest = { id: 'beta', version: '1.0.0', frontend: () => Promise.resolve({ default: {} }) };
    expect(rootFrontendManifest(manifest, '@acme/plugin-beta')).toBe(manifest);
  });

  it('names the package whose frontend entry exports no manifest', () => {
    expect(() => rootFrontendManifest(undefined, '@acme/plugin-beta')).toThrow(
      '@acme/plugin-beta: its frontend entry exports no frontend manifest under the expected name',
    );
  });
});
