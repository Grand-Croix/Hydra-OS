import { CodecError } from './errors.js';
import { ConsoleAttachMode, ConsoleRole, FrameKind, FrameSchema, type Frame } from './frames.js';

// Tags 0x04 and 0x05 are reserved (serial BREAK and viewer TAKEOVER in an earlier revision).
const KIND_TAG: Record<FrameKind, number> = {
  [FrameKind.DATA]: 0x01,
  [FrameKind.RESIZE]: 0x02,
  [FrameKind.ACK]: 0x03,
  [FrameKind.HELLO]: 0x06,
  [FrameKind.CLOSE]: 0x07,
};

const TAG_KIND: Record<number, FrameKind> = Object.fromEntries(
  Object.entries(KIND_TAG).map(([kind, tag]) => [tag, kind as FrameKind]),
);

const ROLE_TAG: Record<ConsoleRole, number> = {
  [ConsoleRole.PRODUCER]: 0x01,
  [ConsoleRole.CONSUMER]: 0x02,
};

const TAG_ROLE: Record<number, ConsoleRole> = Object.fromEntries(
  Object.entries(ROLE_TAG).map(([role, tag]) => [tag, role as ConsoleRole]),
);

const MODE_TAG: Record<ConsoleAttachMode, number> = {
  [ConsoleAttachMode.WRITE]: 0x01,
  [ConsoleAttachMode.READ_ONLY]: 0x02,
};

const TAG_MODE: Record<number, ConsoleAttachMode> = Object.fromEntries(
  Object.entries(MODE_TAG).map(([mode, tag]) => [tag, mode as ConsoleAttachMode]),
);

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

class Writer {
  private readonly chunks: Uint8Array[] = [];
  private size = 0;

  u8(value: number): void {
    this.chunks.push(Uint8Array.of(value & 0xff));
    this.size += 1;
  }

  u32(value: number): void {
    const v = value >>> 0;
    this.chunks.push(Uint8Array.of((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff));
    this.size += 4;
  }

  u64(value: number): void {
    const b = new Uint8Array(8);
    const big = BigInt(value);
    for (let i = 0; i < 8; i += 1) {
      b[7 - i] = Number((big >> BigInt(i * 8)) & 0xffn);
    }
    this.chunks.push(b);
    this.size += 8;
  }

  bytes(value: Uint8Array): void {
    this.u32(value.length);
    const copy = value.slice();
    this.chunks.push(copy);
    this.size += copy.length;
  }

  string(value: string): void {
    this.bytes(encoder.encode(value));
  }

  finish(): Uint8Array {
    const out = new Uint8Array(this.size);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }
}

class Reader {
  private offset = 0;

  constructor(private readonly view: Uint8Array) {}

  private require(count: number): void {
    if (this.offset + count > this.view.length) {
      throw new CodecError(`truncated frame: need ${count} bytes at offset ${this.offset}`);
    }
  }

  u8(): number {
    this.require(1);
    const value = this.view[this.offset] ?? 0;
    this.offset += 1;
    return value;
  }

  u32(): number {
    this.require(4);
    const value =
      ((this.view[this.offset] ?? 0) * 0x1000000 +
        ((this.view[this.offset + 1] ?? 0) << 16) +
        ((this.view[this.offset + 2] ?? 0) << 8) +
        (this.view[this.offset + 3] ?? 0)) >>>
      0;
    this.offset += 4;
    return value;
  }

  u64(): number {
    this.require(8);
    let value = 0n;
    for (let i = 0; i < 8; i += 1) {
      value = (value << 8n) | BigInt(this.view[this.offset + i] ?? 0);
    }
    this.offset += 8;
    return Number(value);
  }

  bytes(): Uint8Array {
    const length = this.u32();
    this.require(length);
    const slice = this.view.slice(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }

  string(): string {
    return decoder.decode(this.bytes());
  }

  end(): void {
    if (this.offset !== this.view.length) {
      throw new CodecError(`trailing bytes: ${this.view.length - this.offset} unconsumed`);
    }
  }
}

export function encodeFrame(frame: Frame): Uint8Array {
  const parsed = FrameSchema.parse(frame);
  const w = new Writer();
  w.u8(KIND_TAG[parsed.frameKind]);
  switch (parsed.frameKind) {
    case FrameKind.DATA:
      w.u64(parsed.seq);
      w.bytes(parsed.payload);
      break;
    case FrameKind.RESIZE:
      w.u32(parsed.cols);
      w.u32(parsed.rows);
      break;
    case FrameKind.ACK:
      w.u64(parsed.ackedBytes);
      break;
    case FrameKind.HELLO:
      w.string(parsed.sessionId);
      w.string(parsed.plaintextToken);
      w.u8(ROLE_TAG[parsed.role]);
      w.u8(MODE_TAG[parsed.attachMode]);
      break;
    case FrameKind.CLOSE:
      w.string(parsed.reason);
      break;
    default: {
      const _exhaustive: never = parsed;
      throw new CodecError(`unhandled frame kind: ${String(_exhaustive)}`);
    }
  }
  return w.finish();
}

export function decodeFrame(bytes: Uint8Array): Frame {
  try {
    const r = new Reader(bytes);
    const kind = TAG_KIND[r.u8()];
    if (kind === undefined) {
      throw new CodecError('unknown frame kind tag');
    }
    const decoded = readBody(r, kind);
    r.end();
    return FrameSchema.parse(decoded);
  } catch (error) {
    if (error instanceof CodecError) {
      throw error;
    }
    throw new CodecError(`failed to decode frame: ${error instanceof Error ? error.message : String(error)}`, error);
  }
}

function readBody(r: Reader, kind: FrameKind): unknown {
  switch (kind) {
    case FrameKind.DATA:
      return { frameKind: kind, seq: r.u64(), payload: r.bytes() };
    case FrameKind.RESIZE:
      return { frameKind: kind, cols: r.u32(), rows: r.u32() };
    case FrameKind.ACK:
      return { frameKind: kind, ackedBytes: r.u64() };
    case FrameKind.HELLO: {
      const sessionId = r.string();
      const plaintextToken = r.string();
      const role = TAG_ROLE[r.u8()];
      const attachMode = TAG_MODE[r.u8()];
      return { frameKind: kind, sessionId, plaintextToken, role, attachMode };
    }
    case FrameKind.CLOSE:
      return { frameKind: kind, reason: r.string() };
    default: {
      const _exhaustive: never = kind;
      throw new CodecError(`unhandled frame kind: ${String(_exhaustive)}`);
    }
  }
}
