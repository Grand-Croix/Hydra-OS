// Guard: both Swagger sites must keep persistAuthorization disabled.
import { INestApplication } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { API_DOCS_PATHS } from '../docs-paths';
import { registerApiDocs } from '../docs-setup';

vi.mock('../openapi', () => ({
  generateApiDocument: vi.fn(async () => ({
    openapi: '3.0.0',
    info: { title: 't', version: '1' },
    paths: {},
  })),
}));

const app = {
  get: vi.fn(() => ({})),
  getHttpAdapter: () => ({ get: vi.fn() }),
} as unknown as INestApplication;

describe('registerApiDocs', () => {
  beforeEach(() => {
    vi.spyOn(SwaggerModule, 'setup').mockImplementation(() => undefined);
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
});
