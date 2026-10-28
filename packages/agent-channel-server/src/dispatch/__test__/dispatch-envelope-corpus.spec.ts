import { createHash } from 'node:crypto';
import path from 'node:path';

import { loadSync, type AnyDefinition, type ServiceDefinition } from '@grpc/proto-loader';
import { isRecord } from '@repo/utils';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { loadCorpus } from '../../__test__/load-corpus.js';
import { buildDispatchEnvelope, type DispatchWorkRequestFields, type WorkIdFactory } from '../dispatch-envelope';
import { DispatchFailed } from '../grpc.exceptions';

interface EnvelopeInput {
  work_id: string | null;
  device_id: string;
  operation: string;
  input: unknown;
  effective_timeout: number;
  job_id: string | null;
  _factory_state?: string;
  _factory_call_index?: number;
}

interface ExpectedWorkRequest {
  work_id: string;
  operation: string;
  input_hex: string;
  job_id: string;
  deadline: { seconds: number; nanos: number };
}

interface ExpectedOk {
  ok: true;
  work_id_str: string;
  input_hash: string;
  server_message_hex: string;
  work_request: ExpectedWorkRequest;
}

interface ExpectedErr {
  ok: false;
  error_class: 'DispatchFailed';
  error_code: string;
  error_message: string;
  error_details: string | null;
}

interface EnvelopeVector {
  name: string;
  input: EnvelopeInput;
  expected: ExpectedOk | ExpectedErr;
}

interface OkVector extends EnvelopeVector {
  expected: ExpectedOk;
}

interface ErrVector extends EnvelopeVector {
  expected: ExpectedErr;
}

interface DispatchEnvelopeCorpus {
  version: string;
  vectors: EnvelopeVector[];
}

const corpus = loadCorpus<DispatchEnvelopeCorpus>({
  name: 'grpc-dispatch-envelope-v1',
  sha256: 'f1dc81814f6165746c058c8912422054e35560469fd0ef961911bfe4f69cb932',
  minVectors: { vectors: 185 },
});

function asServiceDefinition(def: AnyDefinition): ServiceDefinition {
  if (!('OpenSession' in def)) throw new Error('AgentService.OpenSession not found in proto');
  return def;
}

const PROTO_ROOT = path.resolve(__dirname, '..', '..', '..', '..', '..', 'proto');
const PROTO_PATH = path.join(PROTO_ROOT, 'brokkr', 'agent', 'v1', 'agent.proto');
const packageDef = loadSync(PROTO_PATH, {
  keepCase: false,
  longs: String,
  enums: Number,
  defaults: true,
  oneofs: true,
  includeDirs: [path.dirname(PROTO_PATH), PROTO_ROOT],
});
const { responseSerialize, responseDeserialize } = asServiceDefinition(
  packageDef['brokkr.agent.v1.AgentService'],
).OpenSession;

const decodedServerMessageSchema = z.object({
  kind: z.literal('workRequest'),
  workRequest: z.object({
    workId: z.string(),
    operation: z.string(),
    input: z.instanceof(Buffer),
    jobId: z.string(),
    deadline: z.object({ seconds: z.string(), nanos: z.number() }),
    serverId: z.string(),
    traceparent: z.string(),
    tracestate: z.string(),
  }),
});

const FIRST_FACTORY_VALUE = '00000000-0000-4000-8000-000000000000';

function deterministicWorkIdFactory(): WorkIdFactory {
  let counter = 0;
  return () => {
    const h = (counter++).toString(16).padStart(32, '0');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  };
}

function materializeSentinel(input: unknown): unknown {
  if (!isRecord(input) || !('__non_json_sentinel__' in input)) return input;
  const tag = input.__non_json_sentinel__;
  if (tag === '__bytes__') return BigInt(1);
  if (tag === '__set__') return [BigInt(1), BigInt(2), BigInt(3)];
  if (tag === '__custom_object__') {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    return cyclic;
  }
  throw new Error(`unknown non-json sentinel: ${JSON.stringify(tag)}`);
}

function isOk(vector: EnvelopeVector): vector is OkVector {
  return vector.expected.ok;
}

function isErr(vector: EnvelopeVector): vector is ErrVector {
  return !vector.expected.ok;
}

function isCounterSequence(vector: EnvelopeVector): boolean {
  return vector.name.startsWith('counter_sequence_');
}

function hexToBuffer(hex: string): Buffer {
  return Buffer.from(hex, 'hex');
}

function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex');
}

function parseJsonBytes(bytes: Uint8Array): unknown {
  const parsed: unknown = JSON.parse(Buffer.from(bytes).toString('utf8'));
  return parsed;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function isCanonicalJs(pythonPayload: Buffer): boolean {
  const text = pythonPayload.toString('utf8');
  return JSON.stringify(JSON.parse(text)) === text;
}

function decodeServerMessage(bytes: Buffer): z.infer<typeof decodedServerMessageSchema> {
  return decodedServerMessageSchema.parse(responseDeserialize(bytes));
}

function normalizedWire(bytes: Buffer): unknown {
  const decoded = decodeServerMessage(bytes);
  return { ...decoded, workRequest: { ...decoded.workRequest, input: parseJsonBytes(decoded.workRequest.input) } };
}

function serializeWorkRequest(workRequest: DispatchWorkRequestFields): Buffer {
  return responseSerialize({ workRequest });
}

function buildFromVector(vector: EnvelopeVector, workIdFactory: WorkIdFactory) {
  return buildDispatchEnvelope({
    workId: vector.input.work_id,
    deviceId: vector.input.device_id,
    operation: vector.input.operation,
    input: materializeSentinel(vector.input.input),
    effectiveTimeout: vector.input.effective_timeout,
    jobId: vector.input.job_id,
    workIdFactory,
  });
}

function buildSpot(overrides: { input?: unknown; effectiveTimeout?: number; jobId?: string | null }) {
  return buildDispatchEnvelope({
    workId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    deviceId: 'd',
    operation: 'op',
    input: 'input' in overrides ? overrides.input : {},
    effectiveTimeout: overrides.effectiveTimeout ?? 1,
    jobId: overrides.jobId ?? null,
  });
}

function captureDispatchFailed(run: () => unknown): DispatchFailed {
  try {
    run();
  } catch (error) {
    if (error instanceof DispatchFailed) return error;
    throw error;
  }
  throw new Error('expected buildDispatchEnvelope to raise DispatchFailed');
}

const okVectors = corpus.vectors.filter(isOk);
const replayVectors = okVectors.filter((v) => !isCounterSequence(v));
const errVectors = corpus.vectors.filter(isErr);

describe('grpc-dispatch-envelope-v1 corpus', () => {
  it('carries both successful and INVALID_INPUT vectors', () => {
    expect(okVectors.length).toBeGreaterThan(0);
    expect(errVectors.length).toBeGreaterThan(0);
  });

  it.each(replayVectors.map((v) => [v.name, v] as const))('replays %s', (_name, vector) => {
    const expected = vector.expected;
    const { workIdStr, inputHash, workRequest } = buildFromVector(vector, deterministicWorkIdFactory());
    const pythonPayload = hexToBuffer(expected.work_request.input_hex);

    expect(workIdStr).toBe(expected.work_id_str);
    expect({
      workId: workRequest.workId,
      operation: workRequest.operation,
      jobId: workRequest.jobId,
      deadline: workRequest.deadline,
    }).toEqual({
      workId: expected.work_request.work_id,
      operation: expected.work_request.operation,
      jobId: expected.work_request.job_id,
      deadline: expected.work_request.deadline,
    });
    expect(parseJsonBytes(workRequest.input)).toEqual(parseJsonBytes(pythonPayload));
    expect(inputHash).toBe(sha256Hex(workRequest.input));
    if (isCanonicalJs(pythonPayload)) {
      expect(toHex(workRequest.input)).toBe(expected.work_request.input_hex);
      expect(inputHash).toBe(expected.input_hash);
    }
    expect(normalizedWire(serializeWorkRequest(workRequest))).toEqual(
      normalizedWire(hexToBuffer(expected.server_message_hex)),
    );
  });

  it.each(errVectors.map((v) => [v.name, v] as const))(
    'rejects %s as INVALID_INPUT naming the operation and device',
    (_name, vector) => {
      const expected = vector.expected;
      const error = captureDispatchFailed(() => buildFromVector(vector, deterministicWorkIdFactory()));
      const prefix = `input is not JSON-serializable for operation '${vector.input.operation}' on device '${vector.input.device_id}': `;

      expect(error.code).toBe(expected.error_code);
      expect(error.code).toBe('INVALID_INPUT');
      expect(error.details).toBe(expected.error_details);
      expect(error.details).toBeNull();
      expect(expected.error_message.startsWith(prefix)).toBe(true);
      expect(error.inner_message.startsWith(prefix)).toBe(true);
      expect(expected.error_message.length).toBeGreaterThan(prefix.length);
      expect(error.inner_message.length).toBeGreaterThan(prefix.length);
    },
  );

  it('the Python payload is byte-identical canonical JSON for exactly 90 vectors', () => {
    const canonical = okVectors.filter((v) => isCanonicalJs(hexToBuffer(v.expected.work_request.input_hex)));
    expect(canonical).toHaveLength(90);
  });

  it.each(okVectors.map((v) => [v.name, v] as const))(
    '%s: the Python ServerMessage bytes decode through the grpc-js OpenSession codec to the locked work_request',
    (_name, vector) => {
      const expected = vector.expected.work_request;
      const { workRequest } = decodeServerMessage(hexToBuffer(vector.expected.server_message_hex));

      expect(workRequest.workId).toBe(expected.work_id);
      expect(workRequest.operation).toBe(expected.operation);
      expect(toHex(workRequest.input)).toBe(expected.input_hex);
      expect(workRequest.jobId).toBe(expected.job_id);
      expect(Number(workRequest.deadline.seconds)).toBe(expected.deadline.seconds);
      expect(workRequest.deadline.nanos).toBe(expected.deadline.nanos);
    },
  );

  it('every locked input_hash is the sha256 of its locked input bytes', () => {
    for (const vector of okVectors) {
      expect(sha256Hex(hexToBuffer(vector.expected.work_request.input_hex)), vector.name).toBe(
        vector.expected.input_hash,
      );
    }
  });

  it('passes an explicit work_id through verbatim without consulting the factory', () => {
    const throwingFactory: WorkIdFactory = () => {
      throw new Error('factory must not be called when work_id is explicit');
    };
    const explicit = okVectors.filter((v) => v.input.work_id !== null);
    expect(explicit.length).toBeGreaterThan(0);
    for (const vector of explicit) {
      const { workIdStr, workRequest } = buildFromVector(vector, throwingFactory);
      expect(workIdStr, vector.name).toBe(vector.input.work_id);
      expect(workRequest.workId, vector.name).toBe(vector.input.work_id);
    }
  });

  it("uses the injected factory's first value for every auto-minted work_id", () => {
    const minted = replayVectors.filter((v) => v.input.work_id === null);
    expect(minted.length).toBeGreaterThan(0);
    for (const vector of minted) {
      expect(vector.expected.work_id_str, vector.name).toBe(FIRST_FACTORY_VALUE);
      expect(buildFromVector(vector, deterministicWorkIdFactory()).workIdStr, vector.name).toBe(FIRST_FACTORY_VALUE);
    }
  });

  it('advances one shared factory across the counter_sequence vectors in call-index order', () => {
    const sequence = okVectors
      .filter(isCounterSequence)
      .sort((a, b) => (a.input._factory_call_index ?? 0) - (b.input._factory_call_index ?? 0));
    expect(sequence.length).toBeGreaterThanOrEqual(3);
    const factory = deterministicWorkIdFactory();
    for (const vector of sequence) {
      const { workIdStr, inputHash, workRequest } = buildFromVector(vector, factory);
      expect(workIdStr, vector.name).toBe(vector.expected.work_id_str);
      expect(inputHash, vector.name).toBe(sha256Hex(workRequest.input));
      expect(normalizedWire(serializeWorkRequest(workRequest)), vector.name).toEqual(
        normalizedWire(hexToBuffer(vector.expected.server_message_hex)),
      );
    }
  });

  it('mints a distinct work_id on each call when no factory is injected', () => {
    const args = { workId: null, deviceId: 'd', operation: 'op', input: null, effectiveTimeout: 1, jobId: null };
    expect(buildDispatchEnvelope(args).workIdStr).not.toBe(buildDispatchEnvelope(args).workIdStr);
  });

  it('serialises a null or undefined input as {} so the agent never receives null', () => {
    expect(Buffer.from(buildSpot({ input: null }).workRequest.input).toString('utf8')).toBe('{}');
    expect(Buffer.from(buildSpot({ input: undefined }).workRequest.input).toString('utf8')).toBe('{}');
  });

  it('keeps sub-second precision so a 299.9s timeout is 299s plus 900000000ns', () => {
    expect(buildSpot({ effectiveTimeout: 299.9 }).workRequest.deadline).toEqual({ seconds: 299, nanos: 900_000_000 });
  });

  it('encodes a zero timeout as a zero duration', () => {
    expect(buildSpot({ effectiveTimeout: 0 }).workRequest.deadline).toEqual({ seconds: 0, nanos: 0 });
  });

  it('sends a null job_id as the empty-string proto default', () => {
    expect(buildSpot({ jobId: null }).workRequest.jobId).toBe('');
  });
});
