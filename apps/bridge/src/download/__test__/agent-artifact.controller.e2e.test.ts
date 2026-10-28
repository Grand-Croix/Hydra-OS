import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AgentArtifactModule } from '../agent-artifact.module.js';

describe('AgentArtifactController (e2e)', () => {
  let app: NestFastifyApplication;
  let tmpDir: string;
  let bundlePath: string;
  const bundleBytes = Buffer.from('console.log("agent bundle");');
  const bundleSha256 = createHash('sha256').update(bundleBytes).digest('hex');
  let previousBundleEnv: string | undefined;

  beforeAll(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), 'agent-artifact-'));
    bundlePath = join(tmpDir, 'main.js');
    await writeFile(bundlePath, bundleBytes);
    previousBundleEnv = process.env.AGENT_BUNDLE_PATH;
    process.env.AGENT_BUNDLE_PATH = bundlePath;

    const moduleRef = await Test.createTestingModule({ imports: [AgentArtifactModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
    await rm(tmpDir, { recursive: true, force: true });
    if (previousBundleEnv === undefined) {
      delete process.env.AGENT_BUNDLE_PATH;
    } else {
      process.env.AGENT_BUNDLE_PATH = previousBundleEnv;
    }
  });

  it('streams the bundle bytes with attachment headers', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/agent/bundle' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/octet-stream');
    expect(res.headers['content-length']).toBe(String(bundleBytes.length));
    expect(res.headers['content-disposition']).toBe('attachment; filename=main.js');
    expect(res.rawPayload.equals(bundleBytes)).toBe(true);
    expect(createHash('sha256').update(res.rawPayload).digest('hex')).toBe(bundleSha256);
  });

  it('reports bundle presence, size, and SHA-256 in the inventory without leaking the path', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/agent/inventory' });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({
      bundle: { present: true, sizeBytes: bundleBytes.length, sha256: bundleSha256 },
    });
    expect(res.body).not.toContain(tmpDir);
  });

  it('serves a fresh SHA-256 after the bundle changes (digest memo keys on mtime/size)', async () => {
    const first = await app.inject({ method: 'GET', url: '/api/agent/inventory' });
    expect(JSON.parse(first.body).bundle.sha256).toBe(bundleSha256);

    const updatedBytes = Buffer.from('console.log("agent bundle v2");');
    await writeFile(bundlePath, updatedBytes);
    try {
      const second = await app.inject({ method: 'GET', url: '/api/agent/inventory' });
      expect(JSON.parse(second.body).bundle).toEqual({
        present: true,
        sizeBytes: updatedBytes.length,
        sha256: createHash('sha256').update(updatedBytes).digest('hex'),
      });
    } finally {
      await writeFile(bundlePath, bundleBytes);
    }
  });

  it('404s the bundle download and reports absence when the bundle is missing', async () => {
    process.env.AGENT_BUNDLE_PATH = join(tmpDir, 'missing.js');
    try {
      const download = await app.inject({ method: 'GET', url: '/api/agent/bundle' });
      expect(download.statusCode).toBe(404);
      expect(JSON.parse(download.body)).toEqual({ error: 'agent bundle not found' });

      const inventory = await app.inject({ method: 'GET', url: '/api/agent/inventory' });
      expect(inventory.statusCode).toBe(200);
      expect(JSON.parse(inventory.body)).toEqual({ bundle: { present: false, sizeBytes: 0, sha256: null } });
    } finally {
      process.env.AGENT_BUNDLE_PATH = bundlePath;
    }
  });
});
