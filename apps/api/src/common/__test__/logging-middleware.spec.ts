import { Test } from '@nestjs/testing';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HUB_PROBE_USER_AGENT, LoggingMiddleware } from '../logging-middleware';

const REMOTE_CLIENT = '203.0.113.9';

describe('LoggingMiddleware request line', () => {
  const log = vi.fn();
  let server: express.Express;

  beforeEach(async () => {
    log.mockReset();
    const moduleRef = await Test.createTestingModule({
      providers: [LoggingMiddleware, { provide: `LoggerService${LoggingMiddleware.name}`, useValue: { log } }],
    }).compile();
    const middleware = moduleRef.get(LoggingMiddleware);

    server = express();
    server.set('trust proxy', true);
    server.use((req, res, next) => middleware.use(req, res, next));
    server.use((_req, res) => {
      res.status(200).send('OK');
    });
  });

  it('logs a request from a remote client', async () => {
    await request(server).get('/api/v1/servers').set('X-Forwarded-For', REMOTE_CLIENT).set('User-Agent', 'curl/8');

    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('GET /api/v1/servers 200'));
  });

  it('logs /healthcheck from a remote client that is no known prober', async () => {
    await request(server).get('/healthcheck').set('X-Forwarded-For', REMOTE_CLIENT).set('User-Agent', 'curl/8');

    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
  });

  it.each(['Nomad/1.9.3', 'Azure Traffic Manager Endpoint Monitor', HUB_PROBE_USER_AGENT])(
    'skips /healthcheck from the prober %s',
    async (userAgent) => {
      await request(server).get('/healthcheck').set('X-Forwarded-For', REMOTE_CLIENT).set('User-Agent', userAgent);
      await request(server).get('/api/v1/marker').set('X-Forwarded-For', REMOTE_CLIENT);

      await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
      expect(log).toHaveBeenCalledWith(expect.stringContaining('/api/v1/marker'));
    },
  );

  it.each(['Nomad/1.9.3', 'Go-http-client/1.1', 'curl/8'])(
    'skips /healthcheck/ready from a remote client with the user agent %s',
    async (userAgent) => {
      await request(server)
        .get('/healthcheck/ready')
        .set('X-Forwarded-For', REMOTE_CLIENT)
        .set('User-Agent', userAgent);
      await request(server).get('/api/v1/marker').set('X-Forwarded-For', REMOTE_CLIENT);

      await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
      expect(log).toHaveBeenCalledWith(expect.stringContaining('/api/v1/marker'));
    },
  );

  it('skips a probe path that carries a query string', async () => {
    await request(server).get('/healthcheck/ready?source=lb').set('X-Forwarded-For', REMOTE_CLIENT);
    await request(server).get('/healthcheck?source=lb').set('X-Forwarded-For', REMOTE_CLIENT).set('User-Agent', 'Nomad/1');
    await request(server).get('/api/v1/marker').set('X-Forwarded-For', REMOTE_CLIENT);

    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('/api/v1/marker'));
  });

  it('logs a path that only starts with a probe path', async () => {
    await request(server).get('/healthcheck/ready/deep').set('X-Forwarded-For', REMOTE_CLIENT);

    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('/healthcheck/ready/deep'));
  });
});
