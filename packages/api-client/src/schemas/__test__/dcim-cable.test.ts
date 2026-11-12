import { describe, expect, it } from 'vitest';
import { CreateDcimCableRequestSchema, DcimCableListQuerySchema, DcimCableSchema, DcimCableTraceSchema } from '../dcim';

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';

describe('CreateDcimCableRequestSchema terminations', () => {
  it('accepts a body with both A and B terminations', () => {
    const result = CreateDcimCableRequestSchema.safeParse({
      type: 'CAT6',
      status: 'CONNECTED',
      aTermination: { type: 'INTERFACE', id: A },
      bTermination: { type: 'INTERFACE', id: B },
    });
    expect(result.success).toBe(true);
  });

  it('rejects a body with no terminations (the bug: cable could never be created)', () => {
    const result = CreateDcimCableRequestSchema.safeParse({ type: 'CAT6', status: 'CONNECTED' });
    expect(result.success).toBe(false);
  });

  it('rejects a body missing the B-side termination', () => {
    const result = CreateDcimCableRequestSchema.safeParse({
      aTermination: { type: 'INTERFACE', id: A },
    });
    expect(result.success).toBe(false);
  });

  it('rejects an unknown termination type', () => {
    const result = CreateDcimCableRequestSchema.safeParse({
      aTermination: { type: 'NOT_A_PORT', id: A },
      bTermination: { type: 'INTERFACE', id: B },
    });
    expect(result.success).toBe(false);
  });
});

const end = {
  port: { id: A, name: 'eth0', type: 'INTERFACE' },
  device: { id: B, name: 'gpu-01', role: 'Server' },
  circuit: null,
  rack: null,
  zone: { id: A, name: 'Lab' },
};

const cable = {
  id: A,
  type: 'DAC',
  status: 'CONNECTED',
  label: null,
  color: null,
  length: null,
  lengthUnit: null,
  description: null,
  cableDetails: null,
  aTermination: end,
  bTermination: null,
  terminationCount: 1,
  typeMismatch: false,
  tags: [],
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

describe('DcimCableSchema ends', () => {
  it('accepts a one-ended cable with an unracked device', () => {
    expect(DcimCableSchema.safeParse(cable).success).toBe(true);
  });

  it('rejects an end without its device', () => {
    const { device: _device, ...portOnly } = end;
    expect(DcimCableSchema.safeParse({ ...cable, aTermination: portOnly }).success).toBe(false);
  });

  it('rejects more than two terminations', () => {
    expect(DcimCableSchema.safeParse({ ...cable, terminationCount: 3 }).success).toBe(false);
  });
});

describe('DcimCableListQuerySchema', () => {
  it('parses the flag filters and a single tag id', () => {
    const result = DcimCableListQuerySchema.parse({ unterminated: 'true', typeMismatch: '0', tagId: A, deviceId: B });
    expect(result).toMatchObject({ unterminated: true, typeMismatch: false, tagId: [A], deviceId: B });
  });

  it('rejects a non-uuid device filter', () => {
    expect(DcimCableListQuerySchema.safeParse({ deviceId: 'gpu-01' }).success).toBe(false);
  });
});

const circuitEnd = {
  port: { id: B, name: 'Side A', type: 'CIRCUIT_TERMINATION' },
  device: null,
  circuit: { id: A, cid: 'CID-100', termSide: 'A' },
};

const trace = {
  origin: { port: end.port, device: end.device, circuit: null },
  complete: true,
  stopReason: 'providerNetwork',
  segments: [
    {
      near: { port: end.port, device: end.device, circuit: null },
      cable: { id: A, label: null, status: 'CONNECTED', type: 'DAC', length: null, lengthUnit: null },
      far: circuitEnd,
    },
  ],
  hops: [],
  totalLengthM: null,
  lengthDefinitive: false,
  relatedPaths: [],
};

const patchPanelHop = { frontPort: { id: A, name: 'fp1' }, rearPort: { id: B, name: 'rp1' }, position: 1 };
const circuitHop = { circuit: { id: A, cid: 'CID-100' }, fromSide: 'A', toSide: 'Z' };

describe('DcimCableTraceSchema hops', () => {
  it('accepts a patch-panel hop', () => {
    expect(DcimCableTraceSchema.safeParse({ ...trace, hops: [patchPanelHop] }).success).toBe(true);
  });

  it('accepts a circuit hop', () => {
    expect(DcimCableTraceSchema.safeParse({ ...trace, hops: [circuitHop] }).success).toBe(true);
  });

  it('rejects a circuit hop without the side it leaves from', () => {
    const { toSide: _toSide, ...entryOnly } = circuitHop;
    expect(DcimCableTraceSchema.safeParse({ ...trace, hops: [entryOnly] }).success).toBe(false);
  });

  it('accepts a path end that lands on a circuit side', () => {
    expect(DcimCableTraceSchema.safeParse({ ...trace, origin: circuitEnd }).success).toBe(true);
  });
});

describe('DcimCableTraceSchema stopReason', () => {
  it('requires a stop reason from the documented set', () => {
    const { stopReason: _stopReason, ...withoutReason } = trace;
    expect(DcimCableTraceSchema.safeParse(withoutReason).success).toBe(false);
    expect(DcimCableTraceSchema.safeParse({ ...trace, stopReason: 'unknown' }).success).toBe(false);
    expect(DcimCableTraceSchema.safeParse({ ...trace, complete: false, stopReason: 'ambiguous' }).success).toBe(true);
  });
});
