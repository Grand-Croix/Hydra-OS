import { describe, expect, it } from 'vitest';
import { asdot, asnLabel, asnSessionSide } from '../asn';

describe('asnLabel', () => {
  it('prefixes the number with AS', () => {
    expect(asnLabel(65010)).toBe('AS65010');
  });
});

describe('asdot', () => {
  it('splits a 4-byte asn into high and low 16-bit halves', () => {
    expect(asdot(4200001006)).toBe('64086.60910');
  });

  it('returns null for a 2-byte asn', () => {
    expect(asdot(65010)).toBeNull();
    expect(asdot(65535)).toBeNull();
  });

  it('starts dotted notation right above the 2-byte range', () => {
    expect(asdot(65536)).toBe('1.0');
  });
});

describe('asnSessionSide', () => {
  it('names the side of the session the ASN sits on', () => {
    expect(asnSessionSide({ localAsnId: 'a', remoteAsnId: 'b' }, 'a')).toBe('Local');
    expect(asnSessionSide({ localAsnId: 'a', remoteAsnId: 'b' }, 'b')).toBe('Remote');
    expect(asnSessionSide({ localAsnId: 'a', remoteAsnId: 'a' }, 'a')).toBe('Both');
  });
});
