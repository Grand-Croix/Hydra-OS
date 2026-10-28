import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { normalizeSshKey, parseSshPublicKey } from '../ssh-key';

function sshString(value: string | Buffer): Buffer {
  const bytes = typeof value === 'string' ? Buffer.from(value) : value;
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
}

function jwk(key: ReturnType<typeof generateKeyPairSync>['publicKey'], field: 'x' | 'y' | 'n' | 'e'): Buffer {
  return Buffer.from(String(key.export({ format: 'jwk' })[field]), 'base64url');
}

function mpint(bytes: Buffer): Buffer {
  return sshString((bytes[0] ?? 0) & 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes);
}

function line(type: string, ...fields: Buffer[]): string {
  return `${type} ${Buffer.concat(fields).toString('base64')}`;
}

const KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKVkht1ZdckTEe2WZwwFgJX+cot8xSf5CAYaYqGtQKJ6';
const KEY_BODY = KEY.slice('ssh-ed25519 '.length);
const ed25519Key = generateKeyPairSync('ed25519').publicKey;
const ED25519 = line('ssh-ed25519', sshString('ssh-ed25519'), sshString(jwk(ed25519Key, 'x')));

function ecdsa(curve: 'nistp256' | 'nistp384' | 'nistp521', namedCurve: string): string {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve });
  const point = Buffer.concat([Buffer.from([4]), jwk(publicKey, 'x'), jwk(publicKey, 'y')]);
  const type = `ecdsa-sha2-${curve}`;
  return line(type, sshString(type), sshString(curve), sshString(point));
}

function skEcdsa(): string {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const point = Buffer.concat([Buffer.from([4]), jwk(publicKey, 'x'), jwk(publicKey, 'y')]);
  const type = 'sk-ecdsa-sha2-nistp256@openssh.com';
  return line(type, sshString(type), sshString('nistp256'), sshString(point), sshString('ssh:'));
}

function dss(): string {
  const parameters = [129, 21, 128, 128].map((size) => mpint(Buffer.alloc(size, 0x5a)));
  return line('ssh-dss', sshString('ssh-dss'), ...parameters);
}

function rsa(): string {
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return line('ssh-rsa', sshString('ssh-rsa'), mpint(jwk(publicKey, 'e')), mpint(jwk(publicKey, 'n')));
}

describe('parseSshPublicKey', () => {
  it.each([
    ['ssh-ed25519', ED25519],
    ['ecdsa-sha2-nistp256', ecdsa('nistp256', 'P-256')],
    ['ecdsa-sha2-nistp384', ecdsa('nistp384', 'P-384')],
    ['ecdsa-sha2-nistp521', ecdsa('nistp521', 'P-521')],
    ['ssh-rsa', rsa()],
    ['ssh-dss', dss()],
    ['sk-ecdsa-sha2-nistp256@openssh.com', skEcdsa()],
    [
      'sk-ssh-ed25519@openssh.com',
      line(
        'sk-ssh-ed25519@openssh.com',
        sshString('sk-ssh-ed25519@openssh.com'),
        sshString(jwk(ed25519Key, 'x')),
        sshString('ssh:'),
      ),
    ],
  ])('accepts a valid %s key', (type, key) => {
    expect(parseSshPublicKey(key)).toMatchObject({ type });
  });

  it('returns the decoded key data for fingerprinting', () => {
    const parsed = parseSshPublicKey(`${ED25519} user@host`);
    expect('blob' in parsed && Buffer.from(parsed.blob).toString('base64')).toBe(ED25519.split(' ')[1]);
  });

  it('accepts authorized_keys options before the type, a comment after the data, and unpadded data', () => {
    const unpadded = ED25519.replace(/=+$/, '');
    expect(parseSshPublicKey(`no-pty,from="10.0.0.1" ${unpadded} laptop`)).toHaveProperty('blob');
  });

  it('names an unknown key type', () => {
    expect(parseSshPublicKey(`ssh-foo ${ED25519.split(' ')[1]}`)).toEqual({
      problem: expect.stringMatching(/^Unsupported key type/),
    });
  });

  it.each([['ssh-ed25519'], ['foo ssh-ed25519'], ['']])('refuses %j as incomplete', (key) => {
    expect(parseSshPublicKey(key)).toEqual({ problem: 'Incomplete or improperly formatted key' });
  });

  const [, data = ''] = ED25519.split(' ');
  it.each([
    ['data that is not base64', 'ssh-ed25519 not-a-key!!'],
    ['truncated data', `ssh-ed25519 ${data.slice(0, 40)}`],
    ['trailing bytes', line('ssh-ed25519', Buffer.from(data, 'base64'), sshString('extra'))],
    ['data of another key type', `ssh-rsa ${data}`],
    ['an ecdsa key on the wrong curve', `ecdsa-sha2-nistp384 ${ecdsa('nistp256', 'P-256').split(' ')[1]}`],
    [
      'an ecdsa key under its security-key name',
      `sk-ecdsa-sha2-nistp256@openssh.com ${ecdsa('nistp256', 'P-256').split(' ')[1]}`,
    ],
    ['a short ed25519 key', line('ssh-ed25519', sshString('ssh-ed25519'), sshString(Buffer.alloc(16)))],
  ])('refuses %s', (_, key) => {
    const type = key.split(' ')[0];
    expect(parseSshPublicKey(key)).toEqual({ problem: `The key data is not a valid ${type} public key` });
  });
});

describe('normalizeSshKey', () => {
  it.each(['\n', '\r\n', '\r'])('normalizes a key with %j line endings', (lineEnding) => {
    expect(normalizeSshKey(`# workstation${lineEnding}${KEY}${lineEnding}`)).toBe(KEY);
  });

  it('removes comment lines', () => {
    expect(normalizeSshKey(`# first\n# second\n${KEY}`)).toBe(KEY);
  });

  it('joins wrapped key material', () => {
    expect(normalizeSshKey(`ssh-ed25519 ${KEY_BODY.slice(0, 12)}\n${KEY_BODY.slice(12)}`)).toBe(KEY);
  });

  it('returns an empty string for empty input', () => {
    expect(normalizeSshKey('')).toBe('');
  });

  it('trims surrounding whitespace', () => {
    expect(normalizeSshKey(`  ${KEY}  `)).toBe(KEY);
  });

  it('is idempotent', () => {
    const input = `# workstation\r\nssh-ed25519 ${KEY_BODY.slice(0, 12)}\r\n${KEY_BODY.slice(12)}\r\n`;
    const normalized = normalizeSshKey(input);

    expect(normalizeSshKey(normalized)).toBe(normalized);
  });
});
