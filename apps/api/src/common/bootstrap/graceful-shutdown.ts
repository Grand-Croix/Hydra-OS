import { Logger, ShutdownSignal, type INestApplication } from '@nestjs/common';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { PrismaClient } from '../../prisma/prisma.client';
import { getErrorMessage } from '../error-utils';

// Well inside the Nomad kill_timeout (30 s): app.close() still has to wait for running BullMQ jobs after the drain.
const DRAIN_TIMEOUT_MS = 10_000;

const logger = new Logger('GracefulShutdown');

export interface GracefulShutdownOptions {
  drainTimeoutMs?: number;
}

// In place of app.enableShutdownHooks(): Nest's close() ends the pool (onModuleDestroy) before it closes the HTTP
// server and stops BullMQ workers last, so drain HTTP first, then app.close(), then end the pool.
export function enableGracefulShutdown(app: INestApplication, options: GracefulShutdownOptions = {}): void {
  const server: Server = app.getHttpServer();
  const inFlight = trackInFlightResponses(server);
  const prisma = app.get(PrismaClient);
  const signals = Object.values(ShutdownSignal);
  let started = false;

  const onSignal = async (signal: NodeJS.Signals) => {
    if (started) return;
    started = true;
    try {
      await drainHttpServer(server, inFlight, options.drainTimeoutMs ?? DRAIN_TIMEOUT_MS, signal);
      await app.close();
      await prisma.$disconnect();
      signals.forEach((s) => process.removeListener(s, onSignal));
      // Re-raised with no listener left, so the process ends the way the signal would have (as Nest's own handler does).
      process.kill(process.pid, signal);
    } catch (error) {
      logger.error(`Shutdown on ${signal} failed: ${getErrorMessage(error)}`);
      process.exit(1);
    }
  };
  signals.forEach((s) => process.on(s, onSignal));
}

function trackInFlightResponses(server: Server): Set<ServerResponse> {
  const inFlight = new Set<ServerResponse>();
  server.on('request', (_req: IncomingMessage, res: ServerResponse) => {
    inFlight.add(res);
    res.once('close', () => inFlight.delete(res));
  });
  return inFlight;
}

async function drainHttpServer(
  server: Server,
  inFlight: Set<ServerResponse>,
  timeoutMs: number,
  signal: NodeJS.Signals,
): Promise<void> {
  // Stops accepting and drops idle keep-alive sockets; the callback waits for every other socket to close.
  const closed = new Promise<void>((resolve) => server.close(() => resolve()));
  // An event stream never ends by itself, and EventSource reconnects (to a live instance), so it is cut, not waited for.
  const requests = [...inFlight].filter((res) => !res.req.headers.accept?.includes('text/event-stream'));
  logger.log(`${signal}: stopped accepting connections, draining ${requests.length} in-flight request(s)`);
  for (const res of requests) {
    // Otherwise the socket stays open for keep-alive and the client may send its next request into the close below.
    if (!res.headersSent) res.setHeader('Connection', 'close');
  }

  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(true), timeoutMs);
  });
  const finished = Promise.all(requests.map((res) => new Promise((resolve) => res.once('close', resolve))));
  if (await Promise.race([finished.then(() => false), timedOut])) {
    const open = requests.filter((res) => inFlight.has(res)).length;
    logger.warn(`${open} request(s) still running after ${timeoutMs} ms; closing their connections`);
  }
  clearTimeout(timer);

  server.closeAllConnections();
  await closed;
}
