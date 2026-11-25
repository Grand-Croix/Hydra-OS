import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { CORE_SAGA_NAMES } from '../saga-names.js';
import {
  CORE_SAGA_PAYLOAD_SCHEMAS,
  CoreSagaPayloadRefused,
  type CoreSagaPayloadSchemas,
  validateCoreSagaPayload,
  ZCTRL_OWNED,
} from '../saga-payloads.js';

const PROBE_SCHEMAS = {
  provision: z.object({ status: z.enum(['provisioning', 'reprovisioning']) }).strict(),
  reboot: ZCTRL_OWNED,
} satisfies CoreSagaPayloadSchemas;

describe('CORE_SAGA_PAYLOAD_SCHEMAS', () => {
  it('decides every core saga and nothing else', () => {
    expect(Object.keys(CORE_SAGA_PAYLOAD_SCHEMAS).sort()).toEqual([...CORE_SAGA_NAMES].sort());
  });

  it('leaves every core saga payload with its zone controller schema', () => {
    expect(new Set(Object.values(CORE_SAGA_PAYLOAD_SCHEMAS))).toEqual(new Set([ZCTRL_OWNED]));
  });
});

describe('validateCoreSagaPayload', () => {
  it('passes a zone-controller-owned saga through without parsing', () => {
    expect(() => validateCoreSagaPayload('reboot', { anything: true }, PROBE_SCHEMAS)).not.toThrow();
  });

  it('passes a saga the table does not name, such as a plugin saga', () => {
    expect(() => validateCoreSagaPayload('plugin:ufm:ib_partition_apply', { zone: 1 }, PROBE_SCHEMAS)).not.toThrow();
  });

  it('accepts a payload that its package schema parses', () => {
    expect(() => validateCoreSagaPayload('provision', { status: 'provisioning' }, PROBE_SCHEMAS)).not.toThrow();
  });

  it('refuses a payload that its package schema rejects', () => {
    expect(() => validateCoreSagaPayload('provision', { status: 'deleting' }, PROBE_SCHEMAS)).toThrow(
      CoreSagaPayloadRefused,
    );
    expect(() => validateCoreSagaPayload('provision', { status: 'provisioning', extra: 1 }, PROBE_SCHEMAS)).toThrow(
      /Refused to enqueue saga 'provision'/,
    );
  });

  it('reads only own keys, so a prototype member is not a schema', () => {
    expect(() => validateCoreSagaPayload('toString', {}, PROBE_SCHEMAS)).not.toThrow();
  });

  it('validates no core saga with the default table', () => {
    for (const name of CORE_SAGA_NAMES) {
      expect(() => validateCoreSagaPayload(name, {})).not.toThrow();
    }
  });
});
