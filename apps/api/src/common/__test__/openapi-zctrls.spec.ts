// The public document serves the canonical zone-controller pair undeprecated and the retired pair
// with deprecated: true, both under one section.
import { describe, expect, it } from 'vitest';
import { warmPublicOpenApi } from '../../../test/setup/warm-public-openapi';
import { generateApiDocument } from '../openapi';

warmPublicOpenApi();

const ZCTRLS = '/api/v1/zctrls';
const ZCTRL_BY_ID = '/api/v1/zctrls/{zctrlId}';
const BRIDGES = '/api/v1/bridges';
const BRIDGE_BY_ID = '/api/v1/bridges/{bridgeId}';

describe('public document zone controller routes', () => {
  const doc = () => generateApiDocument(null, ['public']);

  it('lists both canonical paths as served public operations', async () => {
    const paths = (await doc()).paths ?? {};

    expect(paths[ZCTRLS]?.get?.operationId).toBe('getZctrls');
    expect(paths[ZCTRL_BY_ID]?.get?.operationId).toBe('getZctrlById');
    expect(paths[ZCTRLS]?.get?.deprecated).toBeUndefined();
    expect(paths[ZCTRL_BY_ID]?.get?.deprecated).toBeUndefined();
  });

  it('keeps both retired paths listed and marks them deprecated', async () => {
    const paths = (await doc()).paths ?? {};

    expect(paths[BRIDGES]?.get?.deprecated).toBe(true);
    expect(paths[BRIDGE_BY_ID]?.get?.deprecated).toBe(true);
  });

  it('groups the canonical and the retired pair under one tag', async () => {
    const paths = (await doc()).paths ?? {};
    const tags = [paths[ZCTRLS], paths[ZCTRL_BY_ID], paths[BRIDGES], paths[BRIDGE_BY_ID]].map(
      (item) => item?.get?.tags,
    );

    for (const tag of tags) expect(tag).toEqual(['Zone Controllers']);
  });

  it('names the replacement in each retired operation description', async () => {
    const paths = (await doc()).paths ?? {};

    expect(paths[BRIDGES]?.get?.description).toContain('`GET /zctrls`');
    expect(paths[BRIDGE_BY_ID]?.get?.description).toContain('`GET /zctrls/:zctrlId`');
  });

  it('publishes the same response schema at both paths of each pair', async () => {
    const paths = (await doc()).paths ?? {};
    const schema = (item: unknown) => {
      const responses = (item as { responses?: Record<string, { content?: Record<string, { schema?: unknown }> }> })
        .responses;
      return responses?.['200']?.content?.['application/json']?.schema;
    };

    expect(schema(paths[ZCTRLS]?.get)).toEqual(schema(paths[BRIDGES]?.get));
    expect(schema(paths[ZCTRL_BY_ID]?.get)).toEqual(schema(paths[BRIDGE_BY_ID]?.get));
  });
});
