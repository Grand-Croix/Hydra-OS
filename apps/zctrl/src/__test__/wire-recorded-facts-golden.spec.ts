// Pins the zone controller half of the two recorded hub/zone controller wire differences in
// wire-recorded-facts-v1; the hub half is
// pinned in apps/api/src/common/redis/__test__/wire-recorded-facts-golden.spec.ts.
import { describe, expect, it, vi } from 'vitest';

import { DnsConfigAtomValueSchema } from '../dns/dns-atom-value.schema';
import { ArmCustomIpxeBootStep } from '../provision/steps/arm-custom-ipxe-boot.step';

import { loadCorpus } from './load-corpus.js';

interface RecordedFactsCorpus {
  version: string;
  zone_id: string;
  ipxe_url: {
    device_id: string;
    key: string;
    wire: string;
    value: string;
    hub_ttl_seconds: number;
    bridge_ttl_seconds: number;
    bridge_platform_slug: string;
    bridge_job_id: string;
  };
  owned_domain: {
    dns_config_base: Record<string, unknown>;
    vectors: Array<{ value: string; hub_accepts: boolean; bridge_accepts: boolean }>;
  };
}

const corpus = loadCorpus<RecordedFactsCorpus>({
  name: 'wire-recorded-facts-v1',
  sha256: '6d4a283d241fd8acbb8170d7497ea676ae457e475e49eecf8ac83b5ffce287c5',
  minVectors: {},
});

describe('wire-recorded-facts-v1 golden corpus (zctrl)', () => {
  it('arms custom iPXE with a plain ipxe_url string for 21600 seconds, not the hub 3600', async () => {
    const fact = corpus.ipxe_url;
    const set = vi.fn(async () => 'OK');

    await new ArmCustomIpxeBootStep({ set }).execute({
      planId: fact.bridge_job_id,
      stepName: 'arm_custom_ipxe_boot',
      deviceId: fact.device_id,
      payload: { platform: { slug: fact.bridge_platform_slug }, lifecycle_data: { ipxe_url: fact.value } },
      jobId: fact.bridge_job_id,
      attempt: 1,
      metadata: {},
      stepResults: {},
    });

    expect(set.mock.calls).toEqual([[fact.key, fact.value, fact.bridge_ttl_seconds, fact.bridge_job_id]]);
    expect(fact.bridge_ttl_seconds).not.toBe(fact.hub_ttl_seconds);
    expect(fact.wire).toBe(`${corpus.zone_id}:${fact.key}`);
  });

  it.each(corpus.owned_domain.vectors.map((v) => [v.value, v] as const))(
    'ownedDomain %s parses on the zone controller exactly when the corpus says',
    (_l, v) => {
      const atom = { ...corpus.owned_domain.dns_config_base, ownedDomain: v.value };
      expect(DnsConfigAtomValueSchema.safeParse(atom).success).toBe(v.bridge_accepts);
    },
  );
});
