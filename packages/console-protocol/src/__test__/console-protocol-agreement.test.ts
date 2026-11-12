import { describe, expect, it } from 'vitest';

import {
  ConsoleAttachMode,
  ConsoleRole,
  FrameKind,
  FrameSchema,
  PRODUCER_INBOUND_FRAME_KINDS,
  ProducerInboundFrameSchema,
  ProducerOutboundFrameSchema,
  closeFrame,
  decodeFrame,
  encodeFrame,
  type Frame,
} from '../index.js';

const everyFrame: Frame[] = [
  { frameKind: FrameKind.DATA, seq: 0, payload: new Uint8Array([0]) },
  { frameKind: FrameKind.RESIZE, cols: 200, rows: 50 },
  { frameKind: FrameKind.ACK, ackedBytes: 12_345 },
  {
    frameKind: FrameKind.HELLO,
    sessionId: 'sess-1',
    plaintextToken: 'tok-1',
    role: ConsoleRole.PRODUCER,
    attachMode: ConsoleAttachMode.WRITE,
  },
  { frameKind: FrameKind.CLOSE, reason: 'done' },
];

// Pinned so a tag renumbering cannot slip past review: every leg of the relay decodes these bytes.
const WIRE_GOLDEN: ReadonlyArray<[FrameKind, number[]]> = [
  [FrameKind.DATA, [0x01, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0]],
  [FrameKind.RESIZE, [0x02, 0, 0, 0, 200, 0, 0, 0, 50]],
  [FrameKind.ACK, [0x03, 0, 0, 0, 0, 0, 0, 0x30, 0x39]],
  [
    FrameKind.HELLO,
    [0x06, 0, 0, 0, 6, 0x73, 0x65, 0x73, 0x73, 0x2d, 0x31, 0, 0, 0, 5, 0x74, 0x6f, 0x6b, 0x2d, 0x31, 0x01, 0x01],
  ],
  [FrameKind.CLOSE, [0x07, 0, 0, 0, 4, 0x64, 0x6f, 0x6e, 0x65]],
];

describe('console-protocol frame-kind self-consistency', () => {
  it('exposes exactly the frame kinds every leg switches on', () => {
    expect(Object.values(FrameKind).sort()).toEqual(['ACK', 'CLOSE', 'DATA', 'HELLO', 'RESIZE'].sort());
  });

  it('names the same attach modes the relay half uses', () => {
    expect(Object.values(ConsoleAttachMode).sort()).toEqual(['READ_ONLY', 'WRITE'].sort());
  });

  it('names the producer and consumer roles', () => {
    expect(Object.values(ConsoleRole).sort()).toEqual(['CONSUMER', 'PRODUCER'].sort());
  });

  it('partitions the producer views so a producer can never emit an ACK or RESIZE', () => {
    const outbound = ProducerOutboundFrameSchema.options.map((o) => o.shape.frameKind.value).sort();
    const inbound = ProducerInboundFrameSchema.options.map((o) => o.shape.frameKind.value).sort();
    expect(outbound).toEqual(['CLOSE', 'DATA', 'HELLO']);
    expect(inbound).toEqual(['ACK', 'CLOSE', 'DATA', 'RESIZE']);
  });

  it('PRODUCER_INBOUND_FRAME_KINDS matches the members of ProducerInboundFrameSchema', () => {
    const fromSchema = ProducerInboundFrameSchema.options.map((o) => o.shape.frameKind.value).sort();
    expect([...PRODUCER_INBOUND_FRAME_KINDS].sort()).toEqual(fromSchema);
  });

  it('closeFrame builds a CLOSE carrying the given reason', () => {
    expect(closeFrame('idle_timeout')).toEqual({ frameKind: FrameKind.CLOSE, reason: 'idle_timeout' });
  });
});

describe('console-protocol round-trip self-consistency', () => {
  it.each(everyFrame.map((frame) => [frame.frameKind, frame] as const))(
    'a %s frame survives an encode/decode/re-encode identity',
    (_kind, frame) => {
      const wire = encodeFrame(frame);
      const decoded = decodeFrame(wire);
      expect(decoded).toEqual(frame);
      expect(Array.from(encodeFrame(decoded))).toEqual(Array.from(wire));
    },
  );

  it.each(WIRE_GOLDEN)('a %s frame encodes to the pinned golden bytes', (kind, golden) => {
    const frame = everyFrame.find((f) => f.frameKind === kind);
    if (frame === undefined) throw new Error(`no fixture for ${kind}`);
    expect(Array.from(encodeFrame(frame))).toEqual(golden);
    expect(decodeFrame(Uint8Array.from(golden))).toEqual(frame);
  });

  it('parses every decoded frame back through the canonical discriminated union', () => {
    for (const frame of everyFrame) {
      const parsed = FrameSchema.safeParse(decodeFrame(encodeFrame(frame)));
      expect(parsed.success).toBe(true);
    }
  });

  it('keeps a producer HELLO byte-distinct from a consumer HELLO on the wire', () => {
    const producer = encodeFrame({
      frameKind: FrameKind.HELLO,
      sessionId: 's',
      plaintextToken: 't',
      role: ConsoleRole.PRODUCER,
      attachMode: ConsoleAttachMode.WRITE,
    });
    const consumer = encodeFrame({
      frameKind: FrameKind.HELLO,
      sessionId: 's',
      plaintextToken: 't',
      role: ConsoleRole.CONSUMER,
      attachMode: ConsoleAttachMode.READ_ONLY,
    });
    expect(Array.from(producer)).not.toEqual(Array.from(consumer));
    expect(decodeFrame(producer)).toMatchObject({ role: ConsoleRole.PRODUCER });
    expect(decodeFrame(consumer)).toMatchObject({ role: ConsoleRole.CONSUMER });
  });
});
