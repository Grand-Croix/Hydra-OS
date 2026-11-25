import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AdminModule } from '../admin.module.js';
import type { CronStateProvider } from '../cron-state.js';
import { CRON_STATE_PROVIDER } from '../cron-state.js';
import { CronsController } from '../crons.controller.js';

interface RecordedResponse {
  status: number | null;
  headers: Record<string, string>;
  body: Buffer | null;
}

function recordingResponse(): { res: unknown; recorded: RecordedResponse } {
  const recorded: RecordedResponse = { status: null, headers: {}, body: null };
  const res = {
    status(code: number) {
      recorded.status = code;
      return this;
    },
    header(name: string, value: string) {
      recorded.headers[name] = value;
      return this;
    },
    send(body: Buffer) {
      recorded.body = body;
      return this;
    },
  };
  return { res, recorded };
}

describe('CronsController', () => {
  describe('with the default empty provider', () => {
    let controller: CronsController;

    beforeEach(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AdminModule] }).compile();
      controller = moduleRef.get(CronsController);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('returns the empty-list bytes when no cron supervisor is wired', () => {
      const { res, recorded } = recordingResponse();
      controller.listCrons(res as never);
      expect(recorded.status).toBe(200);
      expect(recorded.headers['Content-Type']).toBe('application/json');
      expect(recorded.body?.toString('utf8')).toBe('[]\n');
    });
  });

  describe('with a wired provider', () => {
    let controller: CronsController;
    const lastRun = new Date('2026-06-12T10:00:00.000Z');
    const nextRun = new Date('2026-06-12T10:05:00.000Z');

    const provider: CronStateProvider = {
      states: () => [
        {
          name: 'asset-sync',
          intervalSeconds: 300,
          lastRunAt: lastRun,
          lastSuccessAt: null,
          nextRunAt: nextRun,
          lastError: "RuntimeError('sync failed')",
          consecutiveFailures: 2,
          running: false,
        },
      ],
    };

    beforeEach(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AdminModule] })
        .overrideProvider(CRON_STATE_PROVIDER)
        .useValue(provider)
        .compile();
      controller = moduleRef.get(CronsController);
    });

    it('renders the wire object with the canonical byte layout', () => {
      const { res, recorded } = recordingResponse();
      controller.listCrons(res as never);
      const expected =
        '[{' +
        '"consecutive_failures":2,' +
        '"interval_seconds":300.0,' +
        '"last_error":"RuntimeError(\'sync failed\')",' +
        '"last_run_at":"2026-06-12T10:00:00+00:00",' +
        '"last_success_at":null,' +
        '"name":"asset-sync",' +
        '"next_run_at":"2026-06-12T10:05:00+00:00",' +
        '"running":false' +
        '}]\n';
      expect(recorded.status).toBe(200);
      expect(recorded.headers['Content-Type']).toBe('application/json');
      expect(recorded.body?.toString('utf8')).toBe(expected);
    });
  });

  // A fake reply hides the adapter's real method names, so this block drives the route through Fastify itself.
  describe('on the real Fastify adapter', () => {
    let app: NestFastifyApplication;
    const provider: CronStateProvider = {
      states: () => [
        {
          name: 'stranded',
          intervalSeconds: 30,
          lastRunAt: new Date('2026-06-12T10:00:00.123Z'),
          lastSuccessAt: new Date('2026-06-12T10:00:00.123Z'),
          nextRunAt: new Date('2026-06-12T10:00:30.000Z'),
          lastError: null,
          consecutiveFailures: 0,
          running: false,
        },
      ],
    };

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AdminModule] })
        .overrideProvider(CRON_STATE_PROVIDER)
        .useValue(provider)
        .compile();
      app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });

    afterAll(async () => {
      await app.close();
    });

    it('answers GET /admin/crons with 200, the exact Content-Type and the canonical bytes', async () => {
      const res = await app.inject({ method: 'GET', url: '/admin/crons' });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('application/json');
      expect(res.body).toBe(
        '[{' +
          '"consecutive_failures":0,' +
          '"interval_seconds":30.0,' +
          '"last_error":null,' +
          '"last_run_at":"2026-06-12T10:00:00.123000+00:00",' +
          '"last_success_at":"2026-06-12T10:00:00.123000+00:00",' +
          '"name":"stranded",' +
          '"next_run_at":"2026-06-12T10:00:30+00:00",' +
          '"running":false' +
          '}]\n',
      );
    });
  });
});
