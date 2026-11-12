import { OPERATING_SYSTEM_SLUG_PATTERN } from '@repo/api-client';
import { describe, expect, it } from 'vitest';

import { generateApiDocument, injectOsSlugEnum } from '../openapi';

type SlugNode = { path: string; description: unknown; enum: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object';
}

function collectSlugNodes(node: unknown, path: string, out: SlugNode[]): SlugNode[] {
  if (!isRecord(node)) return out;
  if (node.pattern === OPERATING_SYSTEM_SLUG_PATTERN.source) {
    out.push({ path, description: node.description, enum: node.enum });
  }
  for (const [key, value] of Object.entries(node)) {
    collectSlugNodes(value, `${path}/${key}`, out);
  }
  return out;
}

function requestBodyOperatingSystem(doc: unknown, path: string): unknown {
  let node: unknown = doc;
  for (const key of [
    'paths',
    path,
    'patch',
    'requestBody',
    'content',
    'application/json',
    'schema',
    'properties',
    'operatingSystem',
  ]) {
    node = isRecord(node) ? node[key] : undefined;
  }
  return node;
}

describe('injectOsSlugEnum', () => {
  const slugs = ['debian-12', 'ubuntu-24.04'];

  it('adds the slug enum to every OS slug node regardless of description overrides', { timeout: 60_000 }, async () => {
    const doc = await generateApiDocument(null, ['public']);
    injectOsSlugEnum(doc, slugs);

    const nodes = collectSlugNodes(doc, '', []);
    expect(nodes.length).toBeGreaterThan(0);
    for (const node of nodes) {
      expect(node.enum, node.path).toEqual(slugs);
    }

    for (const path of [
      '/api/v1/servers/{deviceId}/provision',
      '/api/v1/deployments/{id}/reprovision',
      '/api/v1/inventory/{id}/provision',
    ]) {
      const operatingSystem = requestBodyOperatingSystem(doc, path);
      expect(operatingSystem, path).toMatchObject({
        description: 'Identifier slug for a base OS layer (kind=BASE). Must exist in the Layer catalog.',
        enum: slugs,
      });
    }
  });

  it('leaves the document untouched when there are no slugs', { timeout: 60_000 }, async () => {
    const doc = await generateApiDocument(null, ['public']);
    injectOsSlugEnum(doc, []);

    for (const node of collectSlugNodes(doc, '', [])) {
      expect(node.enum, node.path).toBeUndefined();
    }
  });
});
