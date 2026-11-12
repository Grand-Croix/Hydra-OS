import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { Injectable, Optional } from '@nestjs/common';

import { FleetProgressSchema, type FleetProgress } from '../common/pc-schemas';
import type { Machine } from '../contract';
import { deriveFleetStatus, supervisorCrashed, type FleetStatus } from '../services/fleet-health';
import { describeFailedInitTask, firstFailedInitTask } from '../services/init-task-facts';
import { OverlayStoreService } from '../services/overlay-store';
import { procIsActive, procIsUp, type PcProcess } from '../services/proc-health';
import { ProcessComposeClient } from '../services/process-compose.client';
import { FleetPowerService } from './fleet-power.service';
import { resolveRoster } from './fleet-roster';
import { FleetTopologyService } from './fleet-topology.service';

export function fleetProgressPath(): string {
  const root = process.env.LOCAL_STATE || join(homedir(), '.local/share/local');
  return join(root, 'state/run/fleet-progress.json');
}

/** The init tasks the fleet process waits on; fleet:init stays so its own failure is still named. */
export const FLEET_INIT_CLOSURE: readonly string[] = [
  'sim:seed',
  'redis-acl:seed',
  'zone-crypto:mint-tokens',
  'zone-crypto:seed-bmc',
  'fleet:init',
];

export interface ProgressReader {
  readProgress(): FleetProgress | null;
}

@Injectable()
export class FleetStatusService {
  constructor(
    private readonly pc: ProcessComposeClient,
    private readonly topology: FleetTopologyService,
    private readonly power: FleetPowerService,
    private readonly overlay: OverlayStoreService,
    @Optional() private readonly reader: ProgressReader = { readProgress: FleetStatusService.readProgressFromDisk },
  ) {}

  static readProgressFromDisk(): FleetProgress | null {
    const path = fleetProgressPath();
    if (!existsSync(path)) return null;
    try {
      // validate the untrusted disk JSON at the boundary; a malformed/partial file → null (no progress).
      return FleetProgressSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
    } catch {
      return null;
    }
  }

  readProgress(): FleetProgress | null {
    return this.reader.readProgress();
  }

  /** Named so the rollup can say which one; an empty process list is no evidence, so it claims nothing. */
  private spokesDown(procs: PcProcess[]): string[] {
    if (procs.length === 0) return [];
    const byName = new Map(procs.map((p) => [p.name, p]));
    return this.overlay
      .labBridges()
      .filter((b) => !procIsUp(byName.get(b.proc)))
      .map((b) => b.proc)
      .sort();
  }

  async status(machines?: Machine[]): Promise<FleetStatus> {
    let procs: PcProcess[] = [];
    try {
      procs = await this.pc.listAll();
    } catch {
      procs = [];
    }
    const fleetProc = procs.find((p) => p.name === 'fleet');
    const roster = resolveRoster({
      vmNodes: () => this.topology.nodeSeeds(),
      baremetalNodes: () => this.topology.baremetalView().nodes,
    });
    const expected = roster.filter((n) => !n.dormant);
    const dormantNames = new Set(roster.filter((n) => n.dormant).map((n) => n.name));
    const list = machines ?? (await this.power.machines().catch(() => []));
    const on = list.filter((m) => m.configured && m.power === 'on');
    // a dormant node the hub powered on for an enrich runs, but it is not one of the fleet's expected members
    const running = on.filter((m) => !dormantNames.has(m.name));
    const unreachable = list.filter((m) => m.configured && m.power === 'unknown').length;
    const prog = this.reader.readProgress();
    const status = (fleetProc?.status ?? '').toLowerCase();
    const terminal = !!fleetProc && !procIsActive(fleetProc) && status !== 'disabled';
    // a clean stop's last stderr line is its teardown chatter, never the reason it stopped
    const crashed = terminal && supervisorCrashed(fleetProc);
    let lastError: string | undefined;
    if (crashed && !prog?.error) {
      const task = firstFailedInitTask(this.pc, FLEET_INIT_CLOSURE);
      lastError = task ? describeFailedInitTask(task) : this.pc.tailError('fleet');
    }
    return deriveFleetStatus(
      fleetProc,
      prog,
      expected.length,
      running.length,
      Date.now(),
      lastError,
      this.spokesDown(procs),
      {
        planes: this.overlay.planes(),
        unreachable,
        dormant: roster.length - expected.length,
        dormantOn: on.length - running.length,
      },
    );
  }
}
