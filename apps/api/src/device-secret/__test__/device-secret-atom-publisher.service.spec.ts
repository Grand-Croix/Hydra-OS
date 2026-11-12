import { Test, TestingModule } from '@nestjs/testing';
import { DeviceSecretActorType, DeviceSecretKind, DeviceSecretPurpose, ZoneSecretPurpose } from '@repo/database';
import { ConfigAtomWriter, TTL_DEVICE_SECRET_SECONDS, deviceSecret } from 'src/common/redis';
import { ZoneSecretService } from 'src/zone-secret/zone-secret.service';
import { Mock, vi } from 'vitest';
import { DeviceSecretAtomPublisher } from '../device-secret-atom-publisher.service';
import { DeviceSecretAtomSchema } from '../device-secret-atom.schema';
import type { SealedSecretEnvelope } from '../device-secret.service';
import { DeviceSecretService } from '../device-secret.service';

const DEVICE_UUID = '11111111-2222-3333-4444-555555555555';
const ZONE_UUID = '22222222-3333-4444-5555-666666666666';
const KEY_UUID = '33333333-4444-5555-6666-777777777777';
const REQUEST_UUID = '44444444-5555-6666-7777-888888888888';
const BRIDGE_ACTOR = { type: DeviceSecretActorType.BRIDGE, id: 'bridge-a' };

function sealedFixture(overrides: Partial<SealedSecretEnvelope> = {}): SealedSecretEnvelope {
  return {
    zoneId: ZONE_UUID,
    zoneKeyId: KEY_UUID,
    deviceId: DEVICE_UUID,
    purpose: DeviceSecretPurpose.BMC,
    kind: DeviceSecretKind.USER,
    keyGen: 3,
    ephPub: Buffer.from('eph-pub-bytes').toString('base64'),
    ciphertext: Buffer.from('sealed-user-pass').toString('base64'),
    tag: Buffer.from('auth-tag-bytes16').toString('base64'),
    ...overrides,
  };
}

describe('DeviceSecretAtomPublisher', () => {
  let service: DeviceSecretAtomPublisher;
  let getCurrentSealedByKind: Mock;
  let hasLiveSecret: Mock;
  let getSnmpDefaultFor: Mock;
  let writeAtomJson: Mock;
  let delKey: Mock;

  beforeEach(async () => {
    getCurrentSealedByKind = vi.fn();
    hasLiveSecret = vi.fn().mockResolvedValue(false);
    getSnmpDefaultFor = vi.fn().mockResolvedValue(null);
    writeAtomJson = vi.fn().mockResolvedValue({ written: true });
    delKey = vi.fn().mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeviceSecretAtomPublisher,
        { provide: DeviceSecretService, useValue: { getCurrentSealedByKind, hasLiveSecret } },
        { provide: ZoneSecretService, useValue: { getSnmpDefaultFor } },
        { provide: ConfigAtomWriter, useValue: { writeAtomJson, delKey } },
        {
          provide: `LoggerService${DeviceSecretAtomPublisher.name}`,
          useValue: {
            log: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
            debug: vi.fn(),
            verbose: vi.fn(),
            setContext: vi.fn().mockReturnThis(),
          },
        },
      ],
    }).compile();

    service = module.get(DeviceSecretAtomPublisher);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('publishes the sealed blob as an envelope under the zone prefix + per-kind key (no TTL)', async () => {
    const sealed = sealedFixture();
    getCurrentSealedByKind.mockResolvedValueOnce(sealed);

    const result = await service.publishCurrent(
      DEVICE_UUID,
      DeviceSecretPurpose.BMC,
      DeviceSecretKind.USER,
      BRIDGE_ACTOR,
      {
        requestId: REQUEST_UUID,
      },
    );

    expect(result).toEqual({ written: true });
    expect(getCurrentSealedByKind).toHaveBeenCalledWith(
      DEVICE_UUID,
      DeviceSecretPurpose.BMC,
      DeviceSecretKind.USER,
      BRIDGE_ACTOR,
    );
    expect(writeAtomJson).toHaveBeenCalledWith(
      ZONE_UUID,
      deviceSecret(DEVICE_UUID, DeviceSecretPurpose.BMC, DeviceSecretKind.USER),
      {
        zoneId: ZONE_UUID,
        zoneKeyId: KEY_UUID,
        deviceId: DEVICE_UUID,
        purpose: DeviceSecretPurpose.BMC,
        kind: DeviceSecretKind.USER,
        keyGen: 3,
        ephPub: sealed.ephPub,
        ciphertext: sealed.ciphertext,
        tag: sealed.tag,
      },
      DeviceSecretAtomSchema,
      TTL_DEVICE_SECRET_SECONDS,
      { request_id: REQUEST_UUID },
    );
  });

  it('keys the atom under device/secrets/purpose/kind, all lowercased', () => {
    expect(deviceSecret(DEVICE_UUID, DeviceSecretPurpose.BMC, DeviceSecretKind.USER)).toBe(
      `device:${DEVICE_UUID}:secrets:bmc:user`,
    );
  });

  it('publishes only the SEALED ciphertext + binding metadata — never the decrypted credential', async () => {
    getCurrentSealedByKind.mockResolvedValueOnce(sealedFixture());
    await service.publishCurrent(DEVICE_UUID, DeviceSecretPurpose.BMC, DeviceSecretKind.USER, BRIDGE_ACTOR);

    const writtenValue = DeviceSecretAtomSchema.parse(writeAtomJson.mock.calls[0][2]);
    expect(Object.keys(writtenValue).sort()).toEqual(
      ['ciphertext', 'deviceId', 'ephPub', 'keyGen', 'kind', 'purpose', 'tag', 'zoneId', 'zoneKeyId'].sort(),
    );
    expect(writtenValue).not.toHaveProperty('user');
    expect(writtenValue).not.toHaveProperty('pass');
    expect(writtenValue).not.toHaveProperty('secret');
    expect(writtenValue.ciphertext).toBe(sealedFixture().ciphertext);
  });

  it('does NOT publish when no live/openable secret exists (absent or invalidated)', async () => {
    getCurrentSealedByKind.mockResolvedValueOnce(null);

    const result = await service.publishCurrent(
      DEVICE_UUID,
      DeviceSecretPurpose.BMC,
      DeviceSecretKind.USER,
      BRIDGE_ACTOR,
    );

    expect(result).toEqual({ written: false, reason: 'no-secret' });
    expect(writeAtomJson).not.toHaveBeenCalled();
  });

  it('passes request_id null when no requestId is supplied', async () => {
    getCurrentSealedByKind.mockResolvedValueOnce(sealedFixture());
    await service.publishCurrent(DEVICE_UUID, DeviceSecretPurpose.BMC, DeviceSecretKind.USER, BRIDGE_ACTOR);
    expect(writeAtomJson.mock.calls[0][5]).toEqual({ request_id: null });
  });

  it('surfaces a stale write result (no throw) when a newer atom won the race', async () => {
    getCurrentSealedByKind.mockResolvedValueOnce(sealedFixture());
    writeAtomJson.mockResolvedValueOnce({ written: false, reason: 'stale' });

    await expect(
      service.publishCurrent(DEVICE_UUID, DeviceSecretPurpose.BMC, DeviceSecretKind.USER, BRIDGE_ACTOR),
    ).resolves.toEqual({ written: false, reason: 'stale' });
  });

  it('fails closed if the resolved blob is malformed (schema mismatch) before any Redis write', async () => {
    getCurrentSealedByKind.mockResolvedValueOnce(sealedFixture({ ephPub: 'not valid base64 !!!' }));

    await expect(
      service.publishCurrent(DEVICE_UUID, DeviceSecretPurpose.BMC, DeviceSecretKind.USER, BRIDGE_ACTOR),
    ).rejects.toThrow();
    expect(writeAtomJson).not.toHaveBeenCalled();
  });

  it.each([
    [DeviceSecretKind.SNMP_V2C, DeviceSecretKind.SNMP_V3],
    [DeviceSecretKind.SNMP_V3, DeviceSecretKind.SNMP_V2C],
  ])('deletes the superseded %s sibling atom when publishing SNMP %s', async (published, superseded) => {
    getCurrentSealedByKind.mockResolvedValue(sealedFixture({ purpose: DeviceSecretPurpose.SNMP, kind: published }));

    await service.publishCurrent(DEVICE_UUID, DeviceSecretPurpose.SNMP, published, BRIDGE_ACTOR);

    expect(delKey).toHaveBeenCalledWith(ZONE_UUID, deviceSecret(DEVICE_UUID, DeviceSecretPurpose.SNMP, superseded));
  });

  it('leaves sibling atoms alone for non-SNMP purposes', async () => {
    getCurrentSealedByKind.mockResolvedValue(sealedFixture());

    await service.publishCurrent(DEVICE_UUID, DeviceSecretPurpose.BMC, DeviceSecretKind.USER, BRIDGE_ACTOR);

    expect(delKey).not.toHaveBeenCalled();
  });

  describe('zone SNMP default', () => {
    const zoneDefault = {
      ...sealedFixture({ deviceId: `zone-${ZONE_UUID}`, kind: DeviceSecretKind.SNMP_V3 }),
      purpose: ZoneSecretPurpose.SNMP_PDU,
    };

    it('publishes the zone default under the device key when the device has no SNMP secret of its own', async () => {
      getCurrentSealedByKind.mockResolvedValue(null);
      getSnmpDefaultFor.mockResolvedValue(zoneDefault);

      const result = await service.publishCurrent(
        DEVICE_UUID,
        DeviceSecretPurpose.SNMP,
        DeviceSecretKind.SNMP_V3,
        BRIDGE_ACTOR,
      );

      expect(result).toEqual({ written: true });
      const [, key, value] = writeAtomJson.mock.calls[0] ?? [];
      expect(key).toBe(deviceSecret(DEVICE_UUID, DeviceSecretPurpose.SNMP, DeviceSecretKind.SNMP_V3));
      expect(value).toMatchObject({ deviceId: `zone-${ZONE_UUID}`, purpose: ZoneSecretPurpose.SNMP_PDU });
    });

    it('never falls back while the device holds a live SNMP secret of the other kind, so its own v2c is not overridden', async () => {
      getCurrentSealedByKind.mockResolvedValue(null);
      hasLiveSecret.mockResolvedValue(true);
      getSnmpDefaultFor.mockResolvedValue(zoneDefault);

      const result = await service.publishCurrent(
        DEVICE_UUID,
        DeviceSecretPurpose.SNMP,
        DeviceSecretKind.SNMP_V3,
        BRIDGE_ACTOR,
      );

      expect(result).toEqual({ written: false, reason: 'no-secret' });
      expect(getSnmpDefaultFor).not.toHaveBeenCalled();
      expect(writeAtomJson).not.toHaveBeenCalled();
    });

    it('prefers the device secret over the zone default', async () => {
      getCurrentSealedByKind.mockResolvedValue(
        sealedFixture({ purpose: DeviceSecretPurpose.SNMP, kind: DeviceSecretKind.SNMP_V3 }),
      );

      await service.publishCurrent(DEVICE_UUID, DeviceSecretPurpose.SNMP, DeviceSecretKind.SNMP_V3, BRIDGE_ACTOR);

      expect(getSnmpDefaultFor).not.toHaveBeenCalled();
      expect(writeAtomJson.mock.calls[0]?.[2]).toMatchObject({ deviceId: DEVICE_UUID });
    });

    it('does not consult the zone for non-SNMP purposes', async () => {
      getCurrentSealedByKind.mockResolvedValue(null);

      await service.publishCurrent(DEVICE_UUID, DeviceSecretPurpose.BMC, DeviceSecretKind.USER, BRIDGE_ACTOR);

      expect(getSnmpDefaultFor).not.toHaveBeenCalled();
    });
  });
});
