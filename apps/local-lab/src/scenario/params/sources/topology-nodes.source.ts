import { Injectable } from '@nestjs/common';

import type { ChoiceItem, StackChoiceSource } from '../stack-choice';

@Injectable()
export class TopologyNodesSource implements StackChoiceSource {
  readonly id = 'topology.nodes';

  available(): boolean {
    return false;
  }

  async list(): Promise<ChoiceItem[]> {
    return [];
  }
}
