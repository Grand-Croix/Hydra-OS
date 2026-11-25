import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { PrismaClient as DatabaseClient } from '@repo/database';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { LoggerService } from 'src/logger/logger.service';

export const HUB_READINESS_PATH = '/healthcheck/ready';
// below the 3 s that the load balancer gives its health check
export const HUB_READINESS_PROBE_LIMIT_MS = 2000;

export const HUB_READINESS_DATABASE = Symbol('HUB_READINESS_DATABASE');
export type HubReadinessDatabase = Pick<DatabaseClient, '$queryRaw' | '$disconnect'>;

export type HubReadiness =
  | { httpStatus: 200; body: { status: 'ok' } }
  | { httpStatus: 503; body: { status: 'unavailable' } };

// a driver error spans several lines, and the line that names the cause is not the first one
const onOneLine = (message: string) => message.replace(/\s+/g, ' ').trim();

const READY: HubReadiness = { httpStatus: 200, body: { status: 'ok' } };
const UNAVAILABLE: HubReadiness = { httpStatus: 503, body: { status: 'unavailable' } };

@Injectable()
export class HubReadinessService implements OnApplicationShutdown {
  private inFlight: Promise<HubReadiness> | undefined;
  private ready: boolean | undefined;

  constructor(
    @Inject(HUB_READINESS_DATABASE) private readonly database: HubReadinessDatabase,
    @Logger(HubReadinessService.name) private readonly logger: LoggerService,
  ) {}

  // the route is public: callers that arrive while a probe runs share its answer and start no query
  check(): Promise<HubReadiness> {
    this.inFlight ??= this.probe().finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.database.$disconnect();
  }

  private async probe(): Promise<HubReadiness> {
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error(`no answer in ${HUB_READINESS_PROBE_LIMIT_MS / 1000} s`)),
        HUB_READINESS_PROBE_LIMIT_MS,
      );
    });
    try {
      // the race still holds a late failure of the query, so that failure is not unhandled
      await Promise.race([this.queryDatabase(), limit]);
      this.noteState(true);
      return READY;
    } catch (error) {
      this.noteState(false, onOneLine(getErrorMessage(error)));
      return UNAVAILABLE;
    } finally {
      clearTimeout(timer);
    }
  }

  private async queryDatabase(): Promise<void> {
    await this.database.$queryRaw`SELECT 1`;
  }

  // the probe runs every few seconds on each allocation: one line for a change of state, none for a repeat
  private noteState(ready: boolean, cause?: string): void {
    if (this.ready === ready) return;
    const wasUnavailable = this.ready === false;
    this.ready = ready;
    if (!ready) {
      this.logger.warn(`Hub is not ready: the database probe failed: ${cause}`);
    } else if (wasUnavailable) {
      this.logger.log('Hub is ready again: the database probe passed');
    }
  }
}
