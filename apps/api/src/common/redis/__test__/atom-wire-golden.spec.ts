// Pins the exact bytes ConfigAtomWriter writes for the atom envelope and every bridge-read atom value to the bridge's
// atom-envelope-bytes-v1 and atom-values-v1 golden corpora; the bridge-side twin is atom-wire-golden.spec.ts there.
import { DeviceRecordSchema } from 'src/brokkr-bridge/device-record/device-record.schema';
import { DhcpAtomSchema, DhcpZoneOpsAtomSchema } from 'src/brokkr-bridge/dhcp/dhcp-atom.schema';
import { DnsConfigAtomSchema, DnsPrefixOverrideAtomSchema } from 'src/brokkr-bridge/dns/dns-atom.schema';
import { DnsRecordsAtomSchema } from 'src/brokkr-bridge/dns/dns-records-atom.schema';
import { NetplanAtomSchema } from 'src/brokkr-bridge/netplan/netplan-atom.schema';
import { DeployTokenSchema } from 'src/brokkr-bridge/server-token/server-token.service';
import { VrrpAtomSchema } from 'src/brokkr-bridge/vrrp/vrrp-atom.schema';
import { DeviceSecretAtomSchema } from 'src/device-secret/device-secret-atom.schema';
import type { LoggerService } from 'src/logger/logger.service';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ConfigAtomWriter } from '../config-atom-writer.service';
import { loadBridgeWireVectors } from './bridge-wire-vectors';

const EnvelopeVectorSchema = z.object({
  name: z.string(),
  writer: z.enum(['writeAtomJson', 'writeAtomString', 'writeAtomError']),
  key: z.string(),
  schema: z.string().optional(),
  value: z.unknown().optional(),
  reason: z.string().optional(),
  ttl_seconds: z.number().int(),
  request_id: z.string().nullable(),
  wire: z.string(),
  bytes: z.string(),
});

const AtomVectorSchema = z.object({
  name: z.string(),
  key: z.string(),
  schema: z.string(),
  ttl_seconds: z.number().int(),
  request_id: z.string().nullable(),
  value: z.unknown(),
  plaintext: z.unknown().optional(),
  wire: z.string(),
  bytes: z.string(),
});

const envelopes = loadBridgeWireVectors(
  'atom-envelope-bytes-v1',
  '02020d03efb450f98fef8eb6345736335bb59b3f702da915ce000f72cbf8722a',
  z.object({ zone_id: z.string(), written_at: z.number().int(), vectors: z.array(EnvelopeVectorSchema) }),
);

const atoms = loadBridgeWireVectors(
  'atom-values-v1',
  '9daf2a056a47e899cef226c006143a309baa2b5197c90948f619494add4b191a',
  z.object({ zone_id: z.string(), written_at: z.number().int(), atoms: z.array(AtomVectorSchema) }),
);

const HUB_VALUE_SCHEMAS: Readonly<Record<string, z.ZodType<unknown>>> = {
  device_record: DeviceRecordSchema,
  device_secret: DeviceSecretAtomSchema,
  netplan: NetplanAtomSchema,
  dhcp: DhcpAtomSchema,
  dhcp_zone_ops: DhcpZoneOpsAtomSchema,
  dns_config: DnsConfigAtomSchema,
  dns_prefix_override: DnsPrefixOverrideAtomSchema,
  dns_records: DnsRecordsAtomSchema,
  vrrp: VrrpAtomSchema,
};

function hubSchema(name: string | undefined): z.ZodType<unknown> {
  const schema = name === undefined ? undefined : HUB_VALUE_SCHEMAS[name];
  if (!schema) throw new Error(`no hub write schema named ${name}`);
  return schema;
}

describe('atom wire golden corpora (hub writer)', () => {
  const evalCalls: unknown[][] = [];
  let writer: ConfigAtomWriter;

  beforeEach(() => {
    evalCalls.length = 0;
    const redis = {
      eval: vi.fn(async (...args: unknown[]) => {
        evalCalls.push(args);
        return 'OK';
      }),
    };
    const logger: Pick<LoggerService, 'log' | 'debug' | 'warn' | 'error'> = {
      log: vi.fn(),
      debug: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    // @ts-expect-error the writer only touches eval on Redis and log/debug on the logger in these paths
    writer = new ConfigAtomWriter(redis, logger);
    vi.spyOn(Date, 'now').mockReturnValue(envelopes.written_at);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function lastWrite(): { wire: unknown; bytes: unknown; writtenAt: unknown; ttl: unknown } {
    const [, , wire, bytes, writtenAt, ttl] = evalCalls.at(-1) ?? [];
    return { wire, bytes, writtenAt, ttl };
  }

  it.each(envelopes.vectors.map((v) => [v.name, v] as const))('%s writes the golden envelope bytes', async (_l, v) => {
    const opts = { request_id: v.request_id };
    if (v.writer === 'writeAtomJson') {
      await writer.writeAtomJson(envelopes.zone_id, v.key, v.value, hubSchema(v.schema), v.ttl_seconds, opts);
    } else if (v.writer === 'writeAtomString') {
      await writer.writeAtomString(envelopes.zone_id, v.key, z.string().parse(v.value), v.ttl_seconds, opts);
    } else {
      await writer.writeAtomError(envelopes.zone_id, v.key, v.reason ?? '', v.ttl_seconds, opts);
    }
    expect(lastWrite()).toEqual({
      wire: v.wire,
      bytes: v.bytes,
      writtenAt: String(envelopes.written_at),
      ttl: String(v.ttl_seconds),
    });
  });

  it.each(atoms.atoms.map((v) => [v.name, v] as const))('%s writes the golden atom bytes', async (_l, v) => {
    await writer.writeAtomJson(atoms.zone_id, v.key, v.value, hubSchema(v.schema), v.ttl_seconds, {
      request_id: v.request_id,
    });
    expect(lastWrite()).toEqual({
      wire: v.wire,
      bytes: v.bytes,
      writtenAt: String(atoms.written_at),
      ttl: String(v.ttl_seconds),
    });
  });

  it('seals the deploy_token plaintext the hub schema produces unchanged', () => {
    const deploy = atoms.atoms.find((v) => v.name === 'deploy_token');
    expect(DeployTokenSchema.parse(deploy?.plaintext)).toEqual(deploy?.plaintext);
  });
});
