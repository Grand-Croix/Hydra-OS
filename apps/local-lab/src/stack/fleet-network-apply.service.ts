import { Inject, Injectable, Logger } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { ApplyPlanSchema, type ApplyPlan } from '@repo/local-lab-contract';
import { getErrorMessage } from '@repo/utils';
import { RunnerService, type RunState } from '../runner/runner.service';
import { spokeNetworkStale } from '../services/applied-manifest';
import { OverlayStoreService, supervisedBridges } from '../services/overlay-store';
import { ProcessComposeClient, procIsDepReady } from '../services/process-compose.client';
import { RenderedConfigService, resolveCatalog } from '../services/rendered-config.service';

const execFileP = promisify(execFile);

/** The engine plan a fleet apply runs, whether it moves the network the bridges read at start, and the
 *  gated restart that makes every bridge re-read it. */
@Injectable()
export class FleetNetworkApplyService {
  private readonly log = new Logger(FleetNetworkApplyService.name);

  constructor(
    @Inject(RunnerService) private readonly runner: Pick<RunnerService, 'repoRoot' | 'emit'>,
    @Inject(ProcessComposeClient)
    private readonly pc: Pick<ProcessComposeClient, 'list' | 'listAll' | 'restartAndWait'>,
    @Inject(RenderedConfigService) private readonly rendered: Pick<RenderedConfigService, 'catalogOrEmpty'>,
    @Inject(OverlayStoreService) private readonly overlay: Pick<OverlayStoreService, 'pendingClasses' | 'labBridges'>,
  ) {}

  /** Plans the staged file under the run's env; FleetTopologyService.applyPlan plans the desired render. */
  async captureApplyPlan(env: Record<string, string>): Promise<ApplyPlan | null> {
    const source = env.LOCAL_FLEET_PATH ?? process.env.LOCAL_FLEET_SOURCE;
    const args = ['-m', 'local.fleet', 'apply', '--plan', ...(source ? ['--source', source] : [])];
    try {
      const { stdout } = await execFileP('python', args, {
        cwd: this.runner.repoRoot,
        env: { ...process.env, ...env },
        timeout: 30_000,
      });
      return ApplyPlanSchema.parse(JSON.parse(stdout));
    } catch (e) {
      this.log.warn(`apply-plan failed: ${getErrorMessage(e)}`);
      return null;
    }
  }

  networkStale(plan: ApplyPlan | null): boolean {
    return spokeNetworkStale(plan, this.overlay.pendingClasses());
  }

  async restartSpokes(run: RunState): Promise<boolean> {
    return this.restartAndGate(run, '[fleet]', await this.bridgeProcesses());
  }

  /** One at a time, each gated Ready before the next, so a zone never has every bridge down at once. */
  async restartAndGate(run: RunState, tag: string, names: readonly string[]): Promise<boolean> {
    if (names.length === 0) {
      this.runner.emit(run, `${tag} no spoke process is supervised — nothing restarted, so nothing is recorded\n`);
      return false;
    }
    for (const name of names) {
      this.runner.emit(run, `${tag} restarting ${name}\n`);
      if (!(await this.pc.restartAndWait(name))) {
        this.runner.emit(run, `${tag} ${name} restart failed (stop or start) — aborting before the gate\n`);
        return false;
      }
      if (!(await this.waitProcessesReady(run, [name], 120_000))) {
        this.runner.emit(run, `${tag} timed out waiting for ${name} to become Ready — check its logs\n`);
        return false;
      }
    }
    return true;
  }

  /** The supervised lab bridges and their replicas: the processes that read the fleet cidrs at start. */
  async bridgeProcesses(): Promise<string[]> {
    return supervisedBridges(
      (await this.pc.list()).map((p) => p.name),
      this.overlay.labBridges(),
    );
  }

  /** Every supervised 'spoke' namespace process: each zone's bridges and replicas, with their telegraf
   *  siblings and the build watcher when those run. */
  async spokeProcesses(): Promise<string[]> {
    const catalog = await this.rendered.catalogOrEmpty();
    return (await this.pc.list())
      .filter((proc) => resolveCatalog(proc.name, catalog)?.entry.namespace === 'spoke')
      .map((proc) => proc.name);
  }

  async waitProcessesReady(run: RunState, names: string[], timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (run.cancelled) return false;
      try {
        const byName = new Map((await this.pc.listAll()).map((p) => [p.name, p]));
        if (names.every((n) => procIsDepReady(byName.get(n)))) return true;
      } catch (error) {
        this.log.debug(`waitProcessesReady poll failed: ${getErrorMessage(error)}`);
      }
      await new Promise((r) => setTimeout(r, 1_000));
    }
    return false;
  }
}
