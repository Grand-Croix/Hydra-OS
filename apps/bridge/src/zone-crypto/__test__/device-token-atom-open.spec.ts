import { derivePublicKey, deviceSecretAad, seal } from '@repo/crypto';
import { Buffer } from 'node:buffer';
import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deployTokenAtomSchema } from '../../device-record/atom/deploy-token.schema';
import { getLogger } from '../../logger/logger.service';
import {
  type DeviceTokenAtomExpectation,
  canFetchDeviceTokenAtom,
  deviceTokenAtomValueSchema,
  resolveDeviceTokenAtom,
} from '../device-token-atom-open';
import { clearActiveZoneCryptoSnapshot, setActiveZoneCryptoSnapshot } from '../zone-crypto.service';

function genPriv(): Buffer {
  return Buffer.from(generateKeyPairSync('x25519').privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32));
}

const hubPriv = genPriv();
const zonePriv = genPriv();
const ZONE_ID = '00000000-0000-0000-0000-000000000001';
const ZONE_KEY_ID = '00000000-0000-0000-0000-0000000000e1';
const DEVICE_ID = '00000000-0000-0000-0000-0000000000aa';
const ATOM = { deployment_os_token: 'test-deploy-token-plaintext', endpoint: 'https://hub.example/ph' };
const EXPECTED: DeviceTokenAtomExpectation = { deviceId: DEVICE_ID, domain: 'deploy_token' };

// Same shape as the hub's DeviceSecretService.sealEphemeral envelope.
function sealAtom(overrides: { deviceId?: string; purpose?: string; kind?: string; record?: unknown } = {}) {
  const fields = {
    zoneId: ZONE_ID,
    zoneKeyId: ZONE_KEY_ID,
    deviceId: overrides.deviceId ?? DEVICE_ID,
    purpose: overrides.purpose ?? 'DEPLOYMENT_OS',
    kind: overrides.kind ?? 'TOKEN',
    keyGen: 2,
  };
  const sealed = seal(
    hubPriv,
    derivePublicKey(zonePriv),
    Buffer.from(JSON.stringify(overrides.record ?? ATOM), 'utf8'),
    deviceSecretAad(fields),
  );
  return {
    ...fields,
    ephPub: sealed.ephPub.toString('base64'),
    ciphertext: sealed.ciphertext.toString('base64'),
    tag: sealed.tag.toString('base64'),
  };
}

describe('canFetchDeviceTokenAtom', () => {
  afterEach(() => {
    clearActiveZoneCryptoSnapshot();
    vi.restoreAllMocks();
  });

  it('allows the fetch once zone crypto is loaded', () => {
    setActiveZoneCryptoSnapshot({
      zonePriv,
      zonePub: derivePublicKey(zonePriv),
      hubPub: derivePublicKey(hubPriv),
      bridgeLocalRoot: Buffer.alloc(32, 7),
      enrolledAt: 1_730_000_000_000,
    });

    expect(canFetchDeviceTokenAtom(EXPECTED)).toBe(true);
  });

  it('logs an error and skips the fetch when the bridge holds no zone key', () => {
    const error = vi.spyOn(getLogger(), 'error').mockResolvedValue();

    expect(canFetchDeviceTokenAtom(EXPECTED)).toBe(false);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('reason=bridge_not_enrolled'), expect.anything());
    expect(error).toHaveBeenCalledWith(expect.stringContaining(DEVICE_ID), expect.anything());
  });
});

describe('resolveDeviceTokenAtom', () => {
  beforeEach(() => {
    setActiveZoneCryptoSnapshot({
      zonePriv,
      zonePub: derivePublicKey(zonePriv),
      hubPub: derivePublicKey(hubPriv),
      bridgeLocalRoot: Buffer.alloc(32, 7),
      enrolledAt: 1_730_000_000_000,
    });
  });
  afterEach(() => {
    clearActiveZoneCryptoSnapshot();
    vi.restoreAllMocks();
  });

  it('opens a sealed deploy_token atom back to the plaintext atom', () => {
    expect(resolveDeviceTokenAtom(sealAtom(), deployTokenAtomSchema, EXPECTED)).toEqual(ATOM);
  });

  it('rejects a plaintext atom', () => {
    const warning = vi.spyOn(getLogger(), 'warning').mockResolvedValue();

    expect(resolveDeviceTokenAtom(ATOM, deployTokenAtomSchema, EXPECTED)).toBeNull();
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('reason=not_sealed'), expect.anything());
    expect(JSON.stringify(warning.mock.calls)).not.toContain(ATOM.deployment_os_token);
  });

  it.each([
    ['device_mismatch', { deviceId: '00000000-0000-0000-0000-0000000000bb' }],
    ['purpose_mismatch', { purpose: 'BROKKR_LIVE' }],
    ['kind_mismatch', { kind: 'USER' }],
  ])('rejects a sealed atom with %s', (reason, overrides) => {
    const warning = vi.spyOn(getLogger(), 'warning').mockResolvedValue();

    expect(resolveDeviceTokenAtom(sealAtom(overrides), deployTokenAtomSchema, EXPECTED)).toBeNull();
    expect(warning).toHaveBeenCalledWith(expect.stringContaining(`reason=${reason}`), expect.anything());
  });

  it('rejects a sealed atom whose authenticated metadata was relabelled', () => {
    const warning = vi.spyOn(getLogger(), 'warning').mockResolvedValue();

    expect(resolveDeviceTokenAtom({ ...sealAtom(), keyGen: 3 }, deployTokenAtomSchema, EXPECTED)).toBeNull();
    expect(resolveDeviceTokenAtom({ ...sealAtom(), zoneId: DEVICE_ID }, deployTokenAtomSchema, EXPECTED)).toBeNull();
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('reason=open_failed'), expect.anything());
  });

  it('rejects a tampered ciphertext without logging token material', () => {
    const warning = vi.spyOn(getLogger(), 'warning').mockResolvedValue();
    const blob = sealAtom();
    const bytes = Buffer.from(blob.ciphertext, 'base64');
    bytes[0] = (bytes[0] ?? 0) ^ 0xff;

    expect(
      resolveDeviceTokenAtom({ ...blob, ciphertext: bytes.toString('base64') }, deployTokenAtomSchema, EXPECTED),
    ).toBeNull();
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('reason=open_failed'), expect.anything());
    const logged = JSON.stringify(warning.mock.calls);
    expect(logged).not.toContain(ATOM.deployment_os_token);
    expect(logged).not.toContain(blob.ciphertext);
  });

  it('rejects a sealed atom whose opened plaintext fails the atom schema without logging its contents', () => {
    const warning = vi.spyOn(getLogger(), 'warning').mockResolvedValue();
    const record = { ...ATOM, unexpected: 'field' };

    expect(resolveDeviceTokenAtom(sealAtom({ record }), deployTokenAtomSchema, EXPECTED)).toBeNull();
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('reason=plaintext_invalid'), expect.anything());
    const logged = JSON.stringify(warning.mock.calls);
    expect(logged).not.toContain(ATOM.deployment_os_token);
    expect(logged).not.toContain(ATOM.endpoint);
  });

  it('fails value validation on rejection so the fetcher treats it as a miss', () => {
    vi.spyOn(getLogger(), 'warning').mockResolvedValue();
    const schema = deviceTokenAtomValueSchema(deployTokenAtomSchema, EXPECTED);

    expect(schema.safeParse(sealAtom()).data).toEqual(ATOM);
    expect(schema.safeParse(ATOM).success).toBe(false);
  });
});
