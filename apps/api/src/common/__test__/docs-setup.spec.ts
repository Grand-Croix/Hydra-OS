// Guard: both Swagger sites must keep persistAuthorization disabled, and API_DOCS_ROUTES must name each path that
// registerApiDocs passes to Swagger or to the adapter. docs-routes.http.spec.ts proves what Swagger mounts below it.
import { INestApplication } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { API_DOCS_PATHS, API_DOCS_ROUTES } from '../docs-paths';
import { registerApiDocs } from '../docs-setup';

vi.mock('../openapi', () => ({
  generateApiDocument: vi.fn(async () => ({
    openapi: '3.0.0',
    info: { title: 't', version: '1' },
    paths: {},
  })),
}));

const adapterGet = vi.fn();
const app = {
  get: vi.fn(() => ({})),
  getHttpAdapter: () => ({ get: adapterGet }),
} as unknown as INestApplication;

describe('registerApiDocs', () => {
  beforeEach(() => {
    adapterGet.mockClear();
    vi.spyOn(SwaggerModule, 'setup')
      .mockImplementation(() => undefined)
      .mockClear();
  });

  it('mounts two swagger UIs with persistAuthorization disabled', async () => {
    await registerApiDocs(app);

    expect(SwaggerModule.setup).toHaveBeenCalledTimes(2);
    expect(SwaggerModule.setup).toHaveBeenCalledWith(
      API_DOCS_PATHS.swaggerV1,
      app,
      expect.any(Function),
      expect.anything(),
    );
    expect(SwaggerModule.setup).toHaveBeenCalledWith(
      API_DOCS_PATHS.swagger,
      app,
      expect.any(Function),
      expect.anything(),
    );
    for (const call of vi.mocked(SwaggerModule.setup).mock.calls) {
      expect(call[3]).toMatchObject({ swaggerOptions: { persistAuthorization: false } });
    }
  });

  it('names in API_DOCS_ROUTES each path that it passes to Swagger or to the adapter', async () => {
    await registerApiDocs(app);

    const mounted = [
      ...vi.mocked(SwaggerModule.setup).mock.calls.map(([path]) => path),
      ...adapterGet.mock.calls.map(([path]) => String(path)),
    ];
    expect(mounted).toHaveLength(4);
    expect(API_DOCS_ROUTES.map(({ path }) => path)).toEqual(expect.arrayContaining(mounted));
  });
});
