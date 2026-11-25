import { API_PREFIX } from '@hydrahost/plugin-sdk';
import { contract } from '@repo/api-client';
import { isRecord } from '@repo/utils';
import { isAppRoute } from '@ts-rest/core';
import { describe, expect, it } from 'vitest';

import { warmPublicOpenApi } from '../../../test/setup/warm-public-openapi';
import { generateApiDocument } from '../../common/openapi';

warmPublicOpenApi();

const STACKS_PATH = `${API_PREFIX}/stacks`;

function isStackPath(path: string): boolean {
  return path === STACKS_PATH || path.startsWith(`${STACKS_PATH}/`);
}

describe('stack routes stay out of the public API document', () => {
  it('omits every stack path from the public document', async () => {
    const doc = await generateApiDocument(null, ['public']);
    expect(Object.keys(doc.paths ?? {}).filter(isStackPath)).toEqual([]);
  });

  it('lists the stack paths in the internal document', async () => {
    const doc = await generateApiDocument(null, ['internal']);
    expect(Object.keys(doc.paths ?? {}).filter(isStackPath)).toContain(STACKS_PATH);
  });

  it('declares every stack route internal so a flip to public is caught before it ships', () => {
    const visibilities = Object.values(contract)
      .filter(isAppRoute)
      .filter((route) => isStackPath(route.path))
      .map((route) => (isRecord(route.metadata) ? route.metadata.visibility : undefined));
    expect(visibilities).toHaveLength(9);
    expect(new Set(visibilities)).toEqual(new Set(['internal']));
  });
});
