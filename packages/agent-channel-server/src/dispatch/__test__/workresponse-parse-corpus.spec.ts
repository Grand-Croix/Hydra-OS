import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../__test__/load-corpus.js';
import { parseResponseOrRaise } from '../dispatch-envelope';
import { DispatchFailed } from '../grpc.exceptions';
import { WorkResponseStatus, bytesToHex, hexToBytes } from '../protobuf-codec';

interface ParsedResponse {
  work_id: string;
  status: number;
  status_name: string | null;
  output_hex: string;
  error: { code: string; message: string; details_json: string };
}

type ParseOutcome =
  | { kind: 'return_response'; response: ParsedResponse }
  | { kind: 'return_none' }
  | {
      kind: 'raise';
      error_class: 'DispatchFailed';
      error_str: string;
      error_code: string;
      error_message: string;
      error_details: string | null;
    };

interface WorkResponseVector {
  name: string;
  comment: string;
  input: { blob_hex: string; work_id: string; allow_in_progress: boolean };
  expected: ParseOutcome;
}

interface WorkResponseParseCorpus {
  version: string;
  vectors: WorkResponseVector[];
}

const corpus = loadCorpus<WorkResponseParseCorpus>({
  name: 'grpc-workresponse-parse-v1',
  sha256: '6b9341a23eb14e059a349229a3d735ea7d1b543bec07e0285692768ae5c10f94',
  minVectors: { vectors: 35 },
});

// The package's unified WorkResponseStatus keys already carry the STATUS_ prefix
// (unlike the bridge enum this corpus was recorded against).
function statusName(status: number): string | null {
  const name: unknown = WorkResponseStatus[status];
  return typeof name === 'string' ? name : null;
}

function captureRaise(run: () => unknown): DispatchFailed {
  try {
    run();
  } catch (error) {
    if (error instanceof DispatchFailed) return error;
    throw error;
  }
  throw new Error('expected parseResponseOrRaise to raise DispatchFailed');
}

function runVector(vector: WorkResponseVector): ParseOutcome {
  const { blob_hex, work_id, allow_in_progress } = vector.input;
  try {
    const outcome = parseResponseOrRaise(hexToBytes(blob_hex), work_id, { allowInProgress: allow_in_progress });
    if (outcome.kind === 'inProgress') return { kind: 'return_none' };
    const { response } = outcome;
    return {
      kind: 'return_response',
      response: {
        work_id: response.workId,
        status: response.status,
        status_name: statusName(response.status),
        output_hex: bytesToHex(response.output),
        error: {
          code: response.error.code,
          message: response.error.message,
          details_json: response.error.detailsJson,
        },
      },
    };
  } catch (error) {
    if (!(error instanceof DispatchFailed)) throw error;
    return {
      kind: 'raise',
      error_class: 'DispatchFailed',
      error_str: error.message,
      error_code: error.code,
      error_message: error.inner_message,
      error_details: error.details,
    };
  }
}

describe('grpc-workresponse-parse-v1 corpus', () => {
  it('exercises exactly the return_response, return_none and raise outcomes', () => {
    expect(new Set(corpus.vectors.map((v) => v.expected.kind))).toEqual(
      new Set(['return_response', 'return_none', 'raise']),
    );
  });

  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s', (_name, vector) => {
    const actual = runVector(vector);
    expect(actual).toEqual(vector.expected);
    if (vector.expected.kind === 'raise') {
      const { blob_hex, work_id, allow_in_progress } = vector.input;
      const error = captureRaise(() =>
        parseResponseOrRaise(hexToBytes(blob_hex), work_id, { allowInProgress: allow_in_progress }),
      );
      expect(error).toBeInstanceOf(DispatchFailed);
      expect(error.message).toBe(vector.expected.error_str);
    }
  });

  it('returns inProgress, never a response, for every in_progress_allow_true vector so the dispatcher re-awaits', () => {
    const vectors = corpus.vectors.filter((v) => v.name.startsWith('in_progress_allow_true'));
    expect(vectors.length).toBeGreaterThanOrEqual(1);
    for (const vector of vectors) {
      expect(
        parseResponseOrRaise(hexToBytes(vector.input.blob_hex), vector.input.work_id, { allowInProgress: true }),
        vector.name,
      ).toEqual({ kind: 'inProgress' });
    }
  });

  it("raises DISPATCH_INVARIANT naming the caller's work id for every in_progress_allow_false vector", () => {
    const vectors = corpus.vectors.filter((v) => v.name.startsWith('in_progress_allow_false'));
    expect(vectors.length).toBeGreaterThanOrEqual(1);
    for (const vector of vectors) {
      const blob = hexToBytes(vector.input.blob_hex);
      const error = captureRaise(() => parseResponseOrRaise(blob, vector.input.work_id, { allowInProgress: false }));
      expect(error.code, vector.name).toBe('DISPATCH_INVARIANT');
      expect(error.inner_message, vector.name).toContain(vector.input.work_id);

      const rebound = captureRaise(() => parseResponseOrRaise(blob, 'caller-work-id', { allowInProgress: false }));
      expect(rebound.inner_message, vector.name).toContain('caller-work-id');
      expect(rebound.inner_message, vector.name).not.toContain(vector.input.work_id);
    }
  });
});
