import { Inject, Injectable } from '@nestjs/common';

import { resolveRoster, type RosterNode } from '../../../fleet/fleet-roster';
import { FleetTopologyService } from '../../../fleet/fleet-topology.service';
import type { ChoiceItem, StackChoiceSource } from '../stack-choice';

// a dormant node has no hub Device row, so a run pinned to it cannot start
export const seededNodeChoices = (roster: RosterNode[]): ChoiceItem[] =>
  roster.flatMap((node, index) => (node.dormant ? [] : [{ value: index, label: node.name }]));

@Injectable()
export class FleetNodesSource implements StackChoiceSource {
  readonly id = 'fleet.nodes';

  constructor(
    @Inject(FleetTopologyService)
    private readonly fleet: Pick<FleetTopologyService, 'nodeSeeds' | 'baremetalView'>,
  ) {}

  available(): boolean {
    return true;
  }

  async list(): Promise<ChoiceItem[]> {
    return seededNodeChoices(
      resolveRoster({
        vmNodes: () => this.fleet.nodeSeeds(),
        baremetalNodes: () => this.fleet.baremetalView().nodes,
      }),
    );
  }
}
