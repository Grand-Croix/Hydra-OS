import { describe, expect, it } from 'vitest';

import { AGENT_BOOTSTRAP_TOKEN_PATH, agentBootstrapAppendix } from '../agent-bootstrap-appendix.js';
import { appendableNewcArchive, buildNewcArchive } from '../newc-archive.js';

const FILE_HEADER =
  '070701' +
  '00000001' +
  '00008180' +
  '00000000' +
  '00000000' +
  '00000001' +
  '00000000' +
  '00000002' +
  '00000000' +
  '00000000' +
  '00000000' +
  '00000000' +
  '00000002' +
  '00000000';

const TRAILER_HEADER =
  '070701' +
  '00000000' +
  '00000000' +
  '00000000' +
  '00000000' +
  '00000001' +
  '00000000' +
  '00000000' +
  '00000000' +
  '00000000' +
  '00000000' +
  '00000000' +
  '0000000B' +
  '00000000';

const EXPECTED_SINGLE_FILE = Buffer.concat([
  Buffer.from(`${FILE_HEADER}a\0`, 'ascii'),
  Buffer.from('hi', 'ascii'),
  Buffer.alloc(2),
  Buffer.from(`${TRAILER_HEADER}TRAILER!!!\0`, 'ascii'),
  Buffer.alloc(3),
]);

describe('buildNewcArchive', () => {
  it('writes a byte-exact newc archive with 4-byte padding and a trailer', () => {
    const archive = buildNewcArchive([{ name: 'a', mode: 0o600, data: Buffer.from('hi') }]);

    expect(archive.equals(EXPECTED_SINGLE_FILE)).toBe(true);
    expect(archive.length % 4).toBe(0);
  });

  it('numbers inodes per entry and keeps the owner and mtime it is given', () => {
    const archive = buildNewcArchive([
      { name: 'x', mode: 0o644, data: Buffer.alloc(0) },
      { name: 'y', mode: 0o600, data: Buffer.alloc(0), uid: 0x10, gid: 0x20, mtime: 0x30 },
    ]).toString('latin1');

    expect(archive.slice(0, 22)).toBe('070701' + '00000001' + '000081A4');
    expect(archive.slice(112, 112 + 54)).toBe(
      '070701' + '00000002' + '00008180' + '00000010' + '00000020' + '00000001' + '00000030',
    );
  });

  it.each(['', '/opt/brokkr/x', 'brokkr/../etc/shadow'])('rejects the unsafe entry name %j', (name) => {
    expect(() => buildNewcArchive([{ name, mode: 0o600, data: Buffer.alloc(0) }])).toThrow(RangeError);
  });

  it('strips file-type bits from the mode', () => {
    const archive = buildNewcArchive([{ name: 'a', mode: 0o40755, data: Buffer.from('hi') }]);

    expect(archive.toString('latin1').slice(14, 22)).toBe('000081ED');
  });
});

describe('appendableNewcArchive', () => {
  it.each([
    [1024, 0],
    [1023, 1],
    [1022, 2],
    [1021, 3],
  ])('pads after %i image bytes with %i zero bytes so the archive starts aligned', (preceding, pad) => {
    const appended = appendableNewcArchive(preceding, [{ name: 'a', mode: 0o600, data: Buffer.from('hi') }]);

    expect(appended.subarray(0, pad).equals(Buffer.alloc(pad))).toBe(true);
    expect(appended.subarray(pad).equals(EXPECTED_SINGLE_FILE)).toBe(true);
    expect((preceding + appended.length) % 4).toBe(0);
  });
});

describe('agentBootstrapAppendix', () => {
  it('carries the token as a root-only file under the overlay path the agent reads', () => {
    const appendix = agentBootstrapAppendix(512, 'tok123');
    const name = `brokkr${AGENT_BOOTSTRAP_TOKEN_PATH}`;

    expect(
      appendix.equals(
        buildNewcArchive([{ name, mode: 0o600, data: Buffer.from('tok123\n') }]),
      ),
    ).toBe(true);
    expect(appendix.toString('latin1').slice(14, 22)).toBe('00008180');
    expect(appendix.toString('latin1')).toContain(`${name}\0`);
  });
});
