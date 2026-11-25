// Proves that each route of API_DOCS_ROUTES answers on a real Nest app after registerApiDocs, and that paths next to
// them do not, so the list that the path alias check reads matches what @nestjs/swagger mounts.
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from 'src/prisma/prisma.client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { API_DOCS_ROUTES } from '../docs-paths';
import { registerApiDocs } from '../docs-setup';

vi.mock('../openapi', () => ({
  generateApiDocument: vi.fn(async () => ({
    openapi: '3.0.0',
    info: { title: 't', version: '1' },
    paths: {},
  })),
}));

@Module({ providers: [{ provide: PrismaClient, useValue: {} }] })
class DocsTestModule {}

function concrete(path: string): string {
  return path.replace('{*path}', 'swagger-ui.css');
}

describe('API docs routes on a real app', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(DocsTestModule, { logger: false });
    await registerApiDocs(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(API_DOCS_ROUTES.map(({ method, path }) => [method, path]))('answers %s %s', async (_method, path) => {
    const response = await request(app.getHttpServer()).get(concrete(path));

    expect(response.status).toBe(200);
  });

  it.each(['/api/v1/swagger-xml', '/api/v1/redoc/page', '/api/v1/redoc-json'])(
    'answers 404 for %s, which no docs route takes',
    async (path) => {
      expect((await request(app.getHttpServer()).get(path)).status).toBe(404);
    },
  );
});
