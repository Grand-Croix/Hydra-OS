import { Injectable } from '@nestjs/common';

import type { LayerChange, LayerDiff } from '../../contract';
import { type BaselineLayer, type LayerCapture, type LayerRequirement, LayerUnavailable } from './baseline-layer';

const REASON = 'network topologies in a bundle are not supported by this checkout yet';

@Injectable()
export class TopologyLayer implements BaselineLayer {
  readonly id = 'topology';

  requires(): LayerRequirement {
    return { ok: false, reason: REASON };
  }

  async capture(): Promise<LayerCapture> {
    return { available: false, reason: REASON, doc: null, excluded: [] };
  }

  async plan(): Promise<LayerChange | null> {
    throw new LayerUnavailable(REASON);
  }

  async apply(): Promise<void> {
    throw new LayerUnavailable(REASON);
  }

  async verify(): Promise<LayerDiff[]> {
    throw new LayerUnavailable(REASON);
  }

  async snapshot(): Promise<unknown> {
    throw new LayerUnavailable(REASON);
  }

  async restore(): Promise<void> {
    throw new LayerUnavailable(REASON);
  }
}
