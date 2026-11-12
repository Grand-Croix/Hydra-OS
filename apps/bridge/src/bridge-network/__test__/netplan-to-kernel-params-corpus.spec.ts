import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../__test__/load-corpus';
import { BOND_PARAM_MAPPING, NetplanToKernelParamsService } from '../netplan-to-kernel-params.service';

interface KernelParamsVector {
  name: string;
  network_config: Record<string, unknown>;
  hostname: string;
  bridge_ip: string;
  active_bridge_ips: string[];
  notes: string;
  expected: string[];
}

interface KernelParamsCorpus {
  version: string;
  bond_param_mapping: Record<string, string>;
  vectors: KernelParamsVector[];
}

const corpus = loadCorpus<KernelParamsCorpus>({
  name: 'netplan-to-kernel-params-v1',
  sha256: '4e6c67c3976673436a237840a6105b451abd0238d1e851339869adecc5d7cb38',
  minVectors: { vectors: 40 },
});

describe('netplan-to-kernel-params-v1 corpus', () => {
  it('BOND_PARAM_MAPPING equals the corpus mapping, key order included, because order drives bond= option order', () => {
    expect(BOND_PARAM_MAPPING).toEqual(corpus.bond_param_mapping);
    expect(Object.keys(BOND_PARAM_MAPPING)).toEqual(Object.keys(corpus.bond_param_mapping));
  });

  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s', (_name, vector) => {
    const result = new NetplanToKernelParamsService().convertNetplanDictToKernelParams(
      vector.network_config,
      vector.hostname,
      vector.bridge_ip,
      vector.active_bridge_ips,
    );

    expect(result, vector.notes).toEqual(vector.expected);
  });
});
