import { describe, expect, it } from 'vitest';

import { CodecError, ConsoleAttachMode, ConsoleRole, FrameKind, decodeFrame, encodeFrame } from '../index.js';

describe('console-protocol codec', () => {
  it('round-trips a DATA frame with an empty payload', () => {
    const frame = { frameKind: FrameKind.DATA, seq: 7, payload: new Uint8Array() } as const;
    expect(decodeFrame(encodeFrame(frame))).toEqual(frame);
  });

  it('preserves large byte sequence numbers on a DATA frame', () => {
    const frame = { frameKind: FrameKind.DATA, seq: Number.MAX_SAFE_INTEGER, payload: new Uint8Array([9]) } as const;
    expect(decodeFrame(encodeFrame(frame))).toEqual(frame);
  });

  it('copies the DATA payload so a later mutation of the source buffer does not alter the wire bytes', () => {
    const payload = new Uint8Array([1, 2, 3]);
    const wire = encodeFrame({ frameKind: FrameKind.DATA, seq: 1, payload });
    payload[0] = 0xff;
    expect(decodeFrame(wire)).toEqual({ frameKind: FrameKind.DATA, seq: 1, payload: new Uint8Array([1, 2, 3]) });
  });

  it('round-trips a HELLO frame carrying role and attach mode', () => {
    const frame = {
      frameKind: FrameKind.HELLO,
      sessionId: 'sess',
      plaintextToken: 'tok',
      role: ConsoleRole.CONSUMER,
      attachMode: ConsoleAttachMode.READ_ONLY,
    } as const;
    expect(decodeFrame(encodeFrame(frame))).toEqual(frame);
  });

  it('round-trips a RESIZE frame at the uint32 ceiling', () => {
    const frame = { frameKind: FrameKind.RESIZE, cols: 0xffffffff, rows: 1 } as const;
    expect(decodeFrame(encodeFrame(frame))).toEqual(frame);
  });

  it('rejects an unknown frame kind tag', () => {
    expect(() => decodeFrame(new Uint8Array([0xff]))).toThrow(CodecError);
  });

  it('rejects the reserved tags of the retired BREAK and TAKEOVER kinds', () => {
    expect(() => decodeFrame(new Uint8Array([0x04]))).toThrow(CodecError);
    expect(() => decodeFrame(new Uint8Array([0x05, 0, 0, 0, 1, 0x61]))).toThrow(CodecError);
  });

  it('rejects an empty buffer', () => {
    expect(() => decodeFrame(new Uint8Array())).toThrow(CodecError);
  });

  it('rejects a truncated frame', () => {
    const wire = encodeFrame({ frameKind: FrameKind.ACK, ackedBytes: 5 });
    expect(() => decodeFrame(wire.subarray(0, wire.length - 1))).toThrow(CodecError);
  });

  it('rejects trailing bytes after a complete frame', () => {
    const wire = encodeFrame({ frameKind: FrameKind.CLOSE, reason: 'done' });
    const padded = new Uint8Array([...wire, 0x00]);
    expect(() => decodeFrame(padded)).toThrow(CodecError);
  });

  it('rejects a HELLO whose role or attach-mode tag is unknown', () => {
    const wire = encodeFrame({
      frameKind: FrameKind.HELLO,
      sessionId: 's',
      plaintextToken: 't',
      role: ConsoleRole.PRODUCER,
      attachMode: ConsoleAttachMode.WRITE,
    });
    const badRole = Uint8Array.from(wire);
    badRole[badRole.length - 2] = 0x09;
    expect(() => decodeFrame(badRole)).toThrow(CodecError);
    const badMode = Uint8Array.from(wire);
    badMode[badMode.length - 1] = 0x09;
    expect(() => decodeFrame(badMode)).toThrow(CodecError);
  });

  it('rejects a string field that is not valid UTF-8', () => {
    const wire = encodeFrame({ frameKind: FrameKind.CLOSE, reason: 'ab' });
    const broken = Uint8Array.from(wire);
    broken[broken.length - 1] = 0xff;
    expect(() => decodeFrame(broken)).toThrow(CodecError);
  });

  it('refuses to encode a frame that fails schema validation', () => {
    expect(() => encodeFrame({ frameKind: FrameKind.ACK, ackedBytes: -1 })).toThrow();
    expect(() => encodeFrame({ frameKind: FrameKind.RESIZE, cols: 0x1_0000_0000, rows: 1 })).toThrow();
  });
});
