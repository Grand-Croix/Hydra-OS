// Replays the hub-written atom bytes in atom-envelope-bytes-v1 and atom-values-v1 through the bridge's envelope and
// value read schemas; the hub-side twin is apps/api/src/common/redis/__test__/atom-wire-golden.spec.ts.
import { describe, expect, it } from 'vitest';
import type { ZodTypeAny } from 'zod';

import { loadCorpus } from '../../../__test__/load-corpus.js';
import { DhcpAtomValueSchema, DhcpZoneOpsAtomValueSchema } from '../../../dhcp/dhcp-atom-value.schema';
import { DnsConfigAtomValueSchema, DnsPrefixOverrideAtomValueSchema } from '../../../dns/dns-atom-value.schema';
import { DnsRecordsAtomValueSchema } from '../../../dns/dns-records-reader.schema';
import { VrrpValueSchema } from '../../../vrrp/vrrp-value.schema';
import { forwardedSecretSchema } from '../../../zone-crypto/device-secret-open';
import { deviceRecordSchema } from '../../device-record.schema';
import { netplanAtomSchema } from '../../netplan/netplan.schema';
import { atomEnvelopeOkSchema, atomEnvelopeSchema } from '../atom-envelope';
import { deployTokenAtomSchema } from '../deploy-token.schema';

interface EnvelopeVector {
  name: string;
  key: string;
  wire: string;
  bytes: string;
}

interface AtomVector extends EnvelopeVector {
  schema: string;
  value: unknown;
  plaintext?: unknown;
}

interface EnvelopeCorpus {
  version: string;
  zone_id: string;
  written_at: number;
  vectors: EnvelopeVector[];
}

interface AtomCorpus {
  version: string;
  zone_id: string;
  written_at: number;
  atoms: AtomVector[];
}

const envelopes = loadCorpus<EnvelopeCorpus>({
  name: 'atom-envelope-bytes-v1',
  sha256: '02020d03efb450f98fef8eb6345736335bb59b3f702da915ce000f72cbf8722a',
  minVectors: { vectors: 4 },
});

const atoms = loadCorpus<AtomCorpus>({
  name: 'atom-values-v1',
  sha256: '9daf2a056a47e899cef226c006143a309baa2b5197c90948f619494add4b191a',
  minVectors: { atoms: 11 },
});

const BRIDGE_VALUE_SCHEMAS: Readonly<Record<string, ZodTypeAny>> = {
  device_record: deviceRecordSchema,
  device_secret: forwardedSecretSchema,
  netplan: netplanAtomSchema,
  dhcp: DhcpAtomValueSchema,
  dhcp_zone_ops: DhcpZoneOpsAtomValueSchema,
  dns_config: DnsConfigAtomValueSchema,
  dns_prefix_override: DnsPrefixOverrideAtomValueSchema,
  dns_records: DnsRecordsAtomValueSchema,
  vrrp: VrrpValueSchema,
};

describe('atom-envelope-bytes-v1 golden corpus (bridge reader)', () => {
  it.each(envelopes.vectors.map((v) => [v.name, v] as const))('%s parses under the strict envelope', (_label, v) => {
    const raw: unknown = JSON.parse(v.bytes);
    expect(atomEnvelopeSchema.parse(raw)).toEqual(raw);
    expect(v.wire).toBe(`${envelopes.zone_id}:${v.key}`);
  });

  it('carries written_at as the frozen capture millis', () => {
    for (const v of envelopes.vectors) {
      expect(atomEnvelopeSchema.parse(JSON.parse(v.bytes)).written_at).toBe(envelopes.written_at);
    }
  });
});

describe('atom-values-v1 golden corpus (bridge reader)', () => {
  it('maps every hub schema in the corpus to a bridge read schema', () => {
    for (const v of atoms.atoms) {
      expect(BRIDGE_VALUE_SCHEMAS[v.schema], v.name).toBeDefined();
    }
  });

  it.each(atoms.atoms.map((v) => [v.name, v] as const))(
    '%s value parses on the bridge without losing a field',
    (_label, v) => {
      const envelope = atomEnvelopeOkSchema.parse(JSON.parse(v.bytes));
      expect(BRIDGE_VALUE_SCHEMAS[v.schema]?.parse(envelope.value)).toEqual(envelope.value);
      expect(v.wire).toBe(`${atoms.zone_id}:${v.key}`);
    },
  );

  it('opens the deploy_token plaintext with the bridge deploy-token schema', () => {
    const deploy = atoms.atoms.find((v) => v.name === 'deploy_token');
    expect(deploy?.plaintext).toBeDefined();
    expect(deployTokenAtomSchema.parse(deploy?.plaintext)).toEqual(deploy?.plaintext);
  });

  it('seals the deploy_token under DEPLOYMENT_OS / TOKEN, the purpose and kind the bridge opener requires', () => {
    const deploy = atoms.atoms.find((v) => v.name === 'deploy_token');
    const sealed = forwardedSecretSchema.parse(atomEnvelopeOkSchema.parse(JSON.parse(deploy?.bytes ?? '')).value);
    expect([sealed.purpose, sealed.kind]).toEqual(['DEPLOYMENT_OS', 'TOKEN']);
  });
});
