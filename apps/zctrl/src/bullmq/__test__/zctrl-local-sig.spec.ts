import { createCipheriv, hkdfSync } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openZctrlLocalJob, sealZctrlLocalJob, type ZctrlLocalRouting } from '../zctrl-local-sig.js';

const KEY = Buffer.alloc(32, 1);
const DATA = {
  plan_id: 'plan-1',
  saga_name: 'provision',
  device_id: 'device-1',
  payload: {
    device_id: 'device-1',
    bmc_ip: '192.0.2.10',
    deployment_os_token: 'secret-token',
  },
};
const ROUTING: ZctrlLocalRouting = {
  job_id: 'device-1-provision-plan-1',
  job_name: 'saga.run',
  queue_name: 'lifecycle',
};

function malformedJsonEnvelope(): Record<string, unknown> {
  const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
  const ts = envelope.__bridge_local_ts;
  if (typeof ts !== 'string') throw new Error('Missing test timestamp');
  const nonce = Buffer.alloc(12, 9);
  const key = Buffer.from(
    hkdfSync('sha256', KEY, Buffer.alloc(0), Buffer.from('brokkr-bridge-local-aead-v1', 'utf8'), 32),
  );
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(
    Buffer.from(
      JSON.stringify({
        job_id: ROUTING.job_id,
        job_name: ROUTING.job_name,
        queue_name: ROUTING.queue_name,
        ts,
        v: 1,
      }),
      'utf8',
    ),
  );
  const ciphertext = Buffer.concat([cipher.update('{', 'utf8'), cipher.final()]);
  return {
    ...envelope,
    __bridge_local_nonce: nonce.toString('base64'),
    __bridge_local_ciphertext: ciphertext.toString('base64'),
    __bridge_local_tag: cipher.getAuthTag().toString('base64'),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-07-29T02:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('zctrl-local envelopes', () => {
  it('seals and opens the complete payload', () => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    expect(JSON.stringify(envelope)).not.toContain('secret-token');
    expect(openZctrlLocalJob(KEY, envelope, ROUTING)).toEqual(DATA);
  });

  it('rejects a tampered timestamp inside the window', () => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    envelope.__bridge_local_ts = String(Number(envelope.__bridge_local_ts) - 1);
    expect(() => openZctrlLocalJob(KEY, envelope, ROUTING)).toThrow();
  });

  it('rejects a tampered authentication tag', () => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    const tag = Buffer.from(String(envelope.__bridge_local_tag), 'base64');
    tag[0] ^= 1;
    envelope.__bridge_local_tag = tag.toString('base64');
    expect(() => openZctrlLocalJob(KEY, envelope, ROUTING)).toThrow();
  });

  it('rejects a timestamp older than 300 seconds', () => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    vi.advanceTimersByTime(301_000);
    expect(() => openZctrlLocalJob(KEY, envelope, ROUTING)).toThrow(
      'Zone-controller-local timestamp is outside the allowed window',
    );
  });

  it('rejects a timestamp more than 60 seconds in the future', () => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    vi.setSystemTime(new Date('2026-07-29T01:58:59Z'));
    expect(() => openZctrlLocalJob(KEY, envelope, ROUTING)).toThrow(
      'Zone-controller-local timestamp is outside the allowed window',
    );
  });

  it('rejects a missing timestamp', () => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    delete envelope.__bridge_local_ts;
    expect(() => openZctrlLocalJob(KEY, envelope, ROUTING)).toThrow('Zone-controller-local timestamp is missing');
  });

  it('rejects corrupted ciphertext', () => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    const ciphertext = Buffer.from(String(envelope.__bridge_local_ciphertext), 'base64');
    ciphertext[0] ^= 1;
    envelope.__bridge_local_ciphertext = ciphertext.toString('base64');
    expect(() => openZctrlLocalJob(KEY, envelope, ROUTING)).toThrow();
  });

  it('rejects a nonce with the wrong length', () => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    envelope.__bridge_local_nonce = Buffer.alloc(11).toString('base64');
    expect(() => openZctrlLocalJob(KEY, envelope, ROUTING)).toThrow(
      'Zone-controller-local encryption fields are invalid',
    );
  });

  it('rejects a tag with the wrong length', () => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    envelope.__bridge_local_tag = Buffer.alloc(15).toString('base64');
    expect(() => openZctrlLocalJob(KEY, envelope, ROUTING)).toThrow(
      'Zone-controller-local encryption fields are invalid',
    );
  });

  it('rejects a missing nonce', () => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    delete envelope.__bridge_local_nonce;
    expect(() => openZctrlLocalJob(KEY, envelope, ROUTING)).toThrow(
      'Zone-controller-local encryption fields are missing',
    );
  });

  it('rejects an unsupported version', () => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    envelope.__bridge_local_v = 2;
    expect(() => openZctrlLocalJob(KEY, envelope, ROUTING)).toThrow(
      'Zone-controller-local encryption fields are missing',
    );
  });

  it('rejects a different encryption key', () => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    expect(() => openZctrlLocalJob(Buffer.alloc(32, 2), envelope, ROUTING)).toThrow();
  });

  it('rejects malformed decrypted JSON', () => {
    expect(() => openZctrlLocalJob(KEY, malformedJsonEnvelope(), ROUTING)).toThrow(SyntaxError);
  });

  it.each([
    { ...ROUTING, job_id: 'other-job' },
    { ...ROUTING, job_name: 'other.name' },
    { ...ROUTING, queue_name: 'other-queue' },
  ])('rejects changed routing fields', (routing) => {
    const envelope = sealZctrlLocalJob(KEY, DATA, ROUTING);
    expect(() => openZctrlLocalJob(KEY, envelope, routing)).toThrow();
  });
});
