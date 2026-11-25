import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../__test__/load-corpus.js';
import { normalizeAgentLogEntry } from '../agent-log-normalize';
import {
  AGENT_LOG_DEFAULT_EMITTER,
  AGENT_LOG_LEVEL_TO_EMITTER,
  REPORTLOGS_MAX_FIELDS_JSON_BYTES,
  REPORTLOGS_MAX_MESSAGE_BYTES,
} from '../logging-constants';

interface LogNormalizeVector {
  name: string;
  branch: string;
  input: { level: string; message: string; fields_json: string; device_id: string };
  expected: {
    emitter: string;
    message: string;
    app_class_name: string;
    job_id: string;
    fields_json_bytes: number;
    fields_json_truncated: boolean;
  };
}

interface AgentLogNormalizeCorpus {
  version: string;
  caps: { message_bytes: number; fields_json_bytes: number };
  emitter_names: Record<string, string>;
  vectors: LogNormalizeVector[];
}

const corpus = loadCorpus<AgentLogNormalizeCorpus>({
  name: 'agent-log-entry-normalize-v1',
  sha256: '177a097e80d24f11c71651853e8743a7152c6aedb4c013e78da12daba0926765',
  minVectors: { vectors: 60 },
});

const JOB_ID_TS_OVERRIDES: Readonly<Record<string, string>> = { job_id_null: 'null' };

const ZCTRL_EMITTERS = ['log_debug', 'log_info', 'log_warning', 'log_error'];

const vectorsByName = new Map(corpus.vectors.map((v) => [v.name, v]));

describe('agent-log-entry-normalize-v1 corpus shape', () => {
  it('corpus caps equal the zone controller byte caps', () => {
    expect(corpus.caps.message_bytes).toBe(REPORTLOGS_MAX_MESSAGE_BYTES);
    expect(corpus.caps.fields_json_bytes).toBe(REPORTLOGS_MAX_FIELDS_JSON_BYTES);
  });

  it('vector names are unique', () => {
    const names = corpus.vectors.map((v) => v.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('corpus level table equals the zone controller level map plus the info default', () => {
    expect(corpus.emitter_names).toEqual({ ...AGENT_LOG_LEVEL_TO_EMITTER, _default: AGENT_LOG_DEFAULT_EMITTER });
  });

  it('every referenced emitter is a zone controller emitter', () => {
    const referenced = new Set([
      ...Object.values(corpus.emitter_names),
      ...corpus.vectors.map((v) => v.expected.emitter),
    ]);
    for (const emitter of referenced) expect(ZCTRL_EMITTERS).toContain(emitter);
  });
});

describe('agent-log-entry-normalize-v1 replay against normalizeAgentLogEntry', () => {
  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s', (_name, v) => {
    const actual = normalizeAgentLogEntry({
      level: v.input.level,
      message: v.input.message,
      fieldsJson: v.input.fields_json,
      deviceId: v.input.device_id,
    });
    expect({
      emitter: actual.emitter,
      message: actual.message,
      appClassName: actual.appClassName,
      jobId: actual.jobId,
      fieldsJsonBytes: actual.fieldsJsonBytes,
      fieldsJsonTruncated: actual.fieldsJsonTruncated,
    }).toEqual({
      emitter: v.expected.emitter,
      message: v.expected.message,
      appClassName: v.expected.app_class_name,
      jobId: JOB_ID_TS_OVERRIDES[v.name] ?? v.expected.job_id,
      fieldsJsonBytes: v.expected.fields_json_bytes,
      fieldsJsonTruncated: v.expected.fields_json_truncated,
    });
  });

  it('the job_id override names a corpus vector and differs from Python', () => {
    for (const [name, jobId] of Object.entries(JOB_ID_TS_OVERRIDES)) {
      expect(vectorsByName.has(name)).toBe(true);
      expect(vectorsByName.get(name)?.expected.job_id).not.toBe(jobId);
    }
  });
});
