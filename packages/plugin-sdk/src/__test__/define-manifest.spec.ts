import { describe, expect, it } from 'vitest';

import { defineFrontendPlugin } from '../define-frontend-plugin';
import { defineManifest } from '../define-manifest';
import { definePlugin } from '../define-plugin';

describe('defineManifest', () => {
  it('returns the manifest it receives', () => {
    const manifest = { id: 'acme', version: '1.2.3', operatorOnly: true };

    expect(defineManifest(manifest)).toBe(manifest);
  });

  it('gives both halves the same id, version and operatorOnly when they spread it', () => {
    const shared = defineManifest({ id: 'acme', version: '1.2.3', operatorOnly: true });
    const backend = definePlugin({ ...shared });
    const frontend = defineFrontendPlugin({ ...shared, frontend: async () => ({}) });

    expect({ id: backend.id, version: backend.version, operatorOnly: backend.operatorOnly }).toEqual(shared);
    expect({ id: frontend.id, version: frontend.version, operatorOnly: frontend.operatorOnly }).toEqual(shared);
  });
});
