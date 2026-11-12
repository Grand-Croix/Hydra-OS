import { ConflictException, Injectable } from '@nestjs/common';

import type { OpLeaseGate } from '../../runner/op-lease-gate';

export interface LeaseHolder {
  kind: 'stack' | 'node';
  scenarioRunId: string;
  label: string;
  nodeIndex: number | null;
}

const describe = (h: LeaseHolder) => `scenario run '${h.label}' (${h.scenarioRunId})`;

// in memory only: the run service re-acquires a lease for every running row at boot
@Injectable()
export class ScenarioLeaseService implements OpLeaseGate {
  private readonly held = new Map<string, LeaseHolder>();

  holders(): LeaseHolder[] {
    return [...this.held.values()];
  }

  acquire(holder: LeaseHolder): void {
    const stack = this.held.get('stack');
    if (stack && stack.scenarioRunId !== holder.scenarioRunId)
      throw new ConflictException(`the stack is leased by ${describe(stack)} — wait for it or cancel it`);
    if (holder.kind === 'stack') {
      const other = this.holders().find((h) => h.scenarioRunId !== holder.scenarioRunId);
      if (other) throw new ConflictException(`${describe(other)} is running — wait for it or cancel it`);
      this.held.set('stack', holder);
      return;
    }
    const key = `node:${holder.nodeIndex ?? 'auto'}`;
    const same = this.held.get(key);
    if (same && same.scenarioRunId !== holder.scenarioRunId)
      throw new ConflictException(`node ${holder.nodeIndex ?? 'auto'} is leased by ${describe(same)}`);
    this.held.set(key, holder);
  }

  release(scenarioRunId: string): void {
    for (const [key, h] of this.held) if (h.scenarioRunId === scenarioRunId) this.held.delete(key);
  }

  assertStackFree(what: string, owner?: string): void {
    const stack = this.held.get('stack');
    if (stack && stack.scenarioRunId !== owner)
      throw new ConflictException(`stack busy: ${describe(stack)} holds the stack lease — '${what}' must wait for it`);
  }
}
