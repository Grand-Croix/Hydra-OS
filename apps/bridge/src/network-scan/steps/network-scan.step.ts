import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { getErrorMessage } from '../../common/error-utils';

import { NetworkScanService, type SubnetScanOutput } from '../../bridge-network/network-scan.service';
import type { SagaContext } from '../../saga-framework/saga.types';
import { publishStepDeadline } from '../../saga-framework/step-deadline';

// lenient on purpose: the strict saga payload schema would turn a missing or null subnet into a throw, not a step result
const stepPayloadSchema = z.object({ subnet: z.string().nullish() });

export interface NetworkScanServiceLike {
  scanNetworks(subnets: string[]): Promise<Record<string, SubnetScanOutput>>;
  scanBudgetMs(subnet: string): number | null;
}

export interface NetworkScanServiceFactoryLike {
  create(opts: { jobId: string }): NetworkScanServiceLike | Promise<NetworkScanServiceLike>;
}

@Injectable()
export class NetworkScanServiceFactory implements NetworkScanServiceFactoryLike {
  create(opts: { jobId: string }): NetworkScanService {
    return new NetworkScanService(opts.jobId);
  }
}

interface NetworkScanStepResult {
  success: boolean;
  error?: string;
  subnets_scanned?: number;
  devices_discovered?: number;
  results?: Record<string, SubnetScanOutput>;
}

@Injectable()
export class NetworkScanStep {
  private readonly logger = new Logger('step-network-scan');

  // the class is the Nest token; the narrower type lets a spec hand in a fake factory
  constructor(@Inject(NetworkScanServiceFactory) private readonly factory: NetworkScanServiceFactoryLike) {}

  async execute(ctx: SagaContext): Promise<NetworkScanStepResult> {
    const subnet = stepPayloadSchema.parse(ctx.payload).subnet ?? '';
    if (!subnet) {
      return { success: false, error: 'No subnet provided' };
    }
    const subnets = [subnet];

    try {
      this.logger.log(`Starting network scan for ${subnets.length} subnet(s) job=${ctx.jobId}`);

      const service = await this.factory.create({ jobId: ctx.jobId });
      await this.publishBudget(ctx, service, subnet);
      const results = await service.scanNetworks(subnets);

      let deviceCount = 0;
      for (const net of Object.values(results)) {
        if (!net.errored) {
          const nested = 'results' in net ? net.results : {};
          deviceCount += Object.keys(nested ?? {}).length;
        }
      }
      this.logger.log(`Network scan completed: ${deviceCount} devices discovered job=${ctx.jobId}`);

      return {
        success: true,
        subnets_scanned: subnets.length,
        devices_discovered: deviceCount,
        results,
      };
    } catch (error) {
      this.logger.error(`Network scan failed: ${getErrorMessage(error)} job=${ctx.jobId}`);
      throw error;
    }
  }

  private async publishBudget(ctx: SagaContext, service: NetworkScanServiceLike, subnet: string): Promise<void> {
    if (ctx.publishDeadline === undefined) return;
    await publishStepDeadline(ctx.publishDeadline, service.scanBudgetMs(subnet), Date.now, (error) => {
      this.logger.error(`Network scan deadline publish failed: ${getErrorMessage(error)} job=${ctx.jobId}`);
    });
  }
}
