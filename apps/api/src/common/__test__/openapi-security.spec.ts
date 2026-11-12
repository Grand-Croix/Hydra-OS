import { API_PREFIX } from '@repo/api-client';
import { describe, expect, it } from 'vitest';
import { generateApiDocument } from '../openapi';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

// Swagger UI attaches an authorized key only to operations whose effective security names its scheme.
describe('generateApiDocument security', () => {
  it('makes every public operation require the ApiKey scheme', async () => {
    const doc = await generateApiDocument(null, ['public']);
    const missing: string[] = [];
    for (const [path, item] of Object.entries(doc.paths ?? {})) {
      for (const method of METHODS) {
        const op = item?.[method];
        if (!op) continue;
        const effective = op.security ?? doc.security ?? [];
        if (!effective.some((req) => 'ApiKey' in req)) missing.push(`${method.toUpperCase()} ${path}`);
      }
    }
    expect(doc.paths?.[`${API_PREFIX}/me`]?.get).toBeDefined();
    expect(missing).toEqual([]);
  });
});
