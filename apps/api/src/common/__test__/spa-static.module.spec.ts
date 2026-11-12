import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import type { Server } from 'node:http';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GateUnavailableErrorFilter } from '../errors/gate-unavailable-error.filter';
import { HttpExceptionFilter } from '../errors/http-exception.filter';
import { LifecycleGateRejectionFilter } from '../errors/lifecycle-gate-rejection.filter';
import { PrismaKnownRequestExceptionFilter } from '../errors/prisma-known-request-exception.filter';
import { RecordNotFoundExceptionFilter } from '../errors/record-not-found-exception.filter';
import { TenantContextRequiredExceptionFilter } from '../errors/tenant-context-required-exception.filter';
import { SpaStaticModule } from '../spa-static.module';

const INDEX_HTML = '<!doctype html><div id="root"></div><script type="module" src="/assets/app-abc123.js"></script>';
const IMMUTABLE = 'public, max-age=31536000, immutable';

describe('SpaStaticModule over a built SPA', () => {
  let app: INestApplication<Server>;
  let dist: string;

  beforeAll(async () => {
    dist = mkdtempSync(join(tmpdir(), 'spa-static-'));
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), INDEX_HTML);
    writeFileSync(join(dist, 'assets', 'app-abc123.js'), 'export {};');
    writeFileSync(join(dist, 'theme-init.js'), '(function () {})();');

    // ServeStaticModule picks its loader from the HTTP adapter while providers resolve, which a
    // compiled TestingModule does before it has one, so boot the way main.ts does.
    app = await NestFactory.create<INestApplication<Server>>(SpaStaticModule.forRoot(dist), { logger: false });
    // The production filters render the 404, so its headers must survive them.
    app.useGlobalFilters(
      new TenantContextRequiredExceptionFilter(),
      new RecordNotFoundExceptionFilter(),
      new PrismaKnownRequestExceptionFilter(),
      new LifecycleGateRejectionFilter(),
      new GateUnavailableErrorFilter(),
      new HttpExceptionFilter(),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    rmSync(dist, { recursive: true, force: true });
  });

  it('serves a hashed asset as immutable for a year', async () => {
    const res = await request(app.getHttpServer()).get('/assets/app-abc123.js');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe(IMMUTABLE);
    expect(res.headers['content-type']).toMatch(/javascript/);
    expect(res.text).toBe('export {};');
  });

  it('keeps an asset immutable on a conditional revalidation', async () => {
    const first = await request(app.getHttpServer()).get('/assets/app-abc123.js');

    const res = await request(app.getHttpServer())
      .get('/assets/app-abc123.js')
      .set('If-None-Match', first.headers['etag']);

    expect(res.status).toBe(304);
    expect(res.headers['cache-control']).toBe(IMMUTABLE);
  });

  it.each(['/assets/app-gone999.js', '/assets/nested/chunk-gone999.css', '/assets/'])(
    'answers a missing asset %s with an uncacheable 404, never index.html',
    async (path) => {
      const res = await request(app.getHttpServer()).get(path);

      expect(res.status).toBe(404);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['content-type']).not.toMatch(/html/);
      expect(res.text).not.toContain('<!doctype html>');
      expect(res.text).not.toContain(dist);
    },
  );

  it('answers HEAD for a missing asset with an uncacheable 404', async () => {
    const res = await request(app.getHttpServer()).head('/assets/app-gone999.js');

    expect(res.status).toBe(404);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it.each(['/', '/index.html'])('serves index.html at %s with no-cache', async (path) => {
    const res = await request(app.getHttpServer()).get(path);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toBe(INDEX_HTML);
  });

  it('serves index.html for a client-side deep link with no-cache', async () => {
    const res = await request(app.getHttpServer()).get('/servers/123');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toBe(INDEX_HTML);
  });

  it('serves a non-hashed public file with no-cache', async () => {
    const res = await request(app.getHttpServer()).get('/theme-init.js');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.text).toBe('(function () {})();');
  });

  it('leaves an unknown /api route to the API 404, not index.html', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/nope');

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).not.toMatch(/html/);
  });
});
