import { ConflictException, NotFoundException } from '@nestjs/common';
import { derivePublicKey, deviceSecretAad, open } from '@repo/crypto';
import { DeviceSecretKind, ZoneSecretPurpose } from '@repo/database';
import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZoneSecretService } from '../zone-secret.service';

const ZONE_ID = '00000000-0000-0000-0000-111111111111';
const ACTOR = { userId: 'dcc-owner', email: 'dcc-owner@hydrahost.test', apiKeyId: 'dcc-key' };
const ZONE_PRIV = randomBytes(32);
const ENROLLMENT = { id: 'zk-1', zonePub: derivePublicKey(ZONE_PRIV), generation: 4 };
const CREATED_AT = new Date('2026-11-03T00:00:00.000Z');
const row = (version: number, kind: DeviceSecretKind = DeviceSecretKind.USER) => ({
  version,
  purpose: ZoneSecretPurpose.SNMP_DEFAULT,
  kind,
  createdAt: CREATED_AT,
  createdById: 'first-writer',
  invalidatedAt: null,
});
const INPUT = {
  purpose: ZoneSecretPurpose.SNMP_DEFAULT,
  kind: DeviceSecretKind.USER,
  secret: { community: 'zbx' },
  ifAbsent: false,
};
const NETRIS = { address: '10.0.0.1', username: 'netris', password: 'n3tris' };

interface SealedRowData {
  version: number;
  kind: DeviceSecretKind;
  ephPub: Buffer;
  ciphertext: Buffer;
  tag: Buffer;
}

function build() {
  const order: string[] = [];
  const tx = {
    $executeRaw: vi.fn(async (_query: TemplateStringsArray, ..._values: unknown[]) => order.push('lock')),
    $queryRaw: vi.fn(async () => {
      order.push('enrollment');
      return [ENROLLMENT];
    }),
    zoneSecret: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(async ({ data }: { data: SealedRowData }) => ({
        ...row(data.version, data.kind),
        createdById: ACTOR.userId,
      })),
    },
  };
  const prisma = {
    zone: { findUnique: vi.fn().mockResolvedValue({ id: ZONE_ID, deletedAt: null }) },
    user: { findMany: vi.fn().mockResolvedValue([{ id: 'first-writer', email: 'first@hydrahost.test' }]) },
    device: { findUnique: vi.fn() },
    zoneSecret: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn() },
    $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
  };
  const zoneCryptoConfig = { privateKey: randomBytes(32) };
  const zoneCryptoRepository = { findEnrollmentByZoneId: vi.fn().mockResolvedValue(ENROLLMENT) };
  const audit = { record: vi.fn() };
  const service = new ZoneSecretService(
    prisma as never,
    zoneCryptoConfig as never,
    zoneCryptoRepository as never,
    audit as never,
    {} as never,
    {} as never,
    { log: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
  );
  return { service, prisma, tx, zoneCryptoConfig, zoneCryptoRepository, audit, order };
}

describe('ZoneSecretService.writeFor', () => {
  let ctx: ReturnType<typeof build>;

  beforeEach(() => {
    ctx = build();
  });

  it('locks, re-reads the enrollment under the lock, then appends version 1 with a zone-scoped WRITE', async () => {
    const result = await ctx.service.writeFor(ACTOR, ZONE_ID, INPUT);

    expect(ctx.order).toEqual(['lock', 'enrollment']);
    expect(ctx.tx.zoneSecret.create.mock.calls[0]?.[0].data).toMatchObject({
      zoneId: ZONE_ID,
      version: 1,
      zoneKeyId: 'zk-1',
      keyGen: 4,
      createdById: ACTOR.userId,
    });
    expect(ctx.audit.record).toHaveBeenCalledWith(
      {
        zoneId: ZONE_ID,
        event: 'WRITE',
        zoneSecretPurpose: ZoneSecretPurpose.SNMP_DEFAULT,
        kind: DeviceSecretKind.USER,
        version: 1,
        actor: { type: 'USER', id: ACTOR.userId },
        payload: { keyGen: 4, apiKeyId: ACTOR.apiKeyId },
      },
      ctx.tx,
    );
    expect(result).toEqual({
      created: true,
      version: expect.objectContaining({ version: 1, createdBy: ACTOR.email }),
    });
  });

  it('serialises on the (zone, purpose) lock and seals a blob only the zone AAD opens', async () => {
    await ctx.service.writeFor(ACTOR, ZONE_ID, { ...INPUT, purpose: ZoneSecretPurpose.NETRIS_CREDENTIALS, secret: NETRIS });

    expect(ctx.tx.$executeRaw.mock.calls[0]?.slice(1)).toEqual([`zone_secret:${ZONE_ID}:NETRIS_CREDENTIALS`]);
    const data = ctx.tx.zoneSecret.create.mock.calls[0]?.[0].data;
    if (!data) throw new Error('writeFor created no row');
    const openUnder = (deviceId: string) =>
      open(
        ZONE_PRIV,
        derivePublicKey(ctx.zoneCryptoConfig.privateKey),
        data.ephPub,
        data.ciphertext,
        data.tag,
        deviceSecretAad({
          zoneId: ZONE_ID,
          zoneKeyId: ENROLLMENT.id,
          deviceId,
          purpose: ZoneSecretPurpose.NETRIS_CREDENTIALS,
          kind: DeviceSecretKind.USER,
          keyGen: ENROLLMENT.generation,
        }),
      );

    expect(JSON.parse(openUnder(`zone-${ZONE_ID}`).toString('utf8'))).toEqual(NETRIS);
    expect(() => openUnder(ZONE_ID)).toThrow();
  });

  it('appends the next version as an UPDATE and omits apiKeyId for a session caller', async () => {
    ctx.tx.zoneSecret.findFirst.mockResolvedValue({ version: 2 });

    await ctx.service.writeFor({ userId: 'ops', email: 'ops@hydrahost.test' }, ZONE_ID, INPUT);

    expect(ctx.audit.record.mock.calls[0]?.[0]).toMatchObject({ event: 'UPDATE', version: 3, payload: { keyGen: 4 } });
  });

  it('reuses the newest live current-key version of any kind for ifAbsent, writing nothing', async () => {
    ctx.tx.zoneSecret.findFirst.mockResolvedValueOnce(row(5, DeviceSecretKind.SNMP_V2C));

    const result = await ctx.service.writeFor(ACTOR, ZONE_ID, { ...INPUT, ifAbsent: true });

    expect(ctx.tx.zoneSecret.findFirst.mock.calls[0]?.[0].where).toEqual({
      zoneId: ZONE_ID,
      purpose: ZoneSecretPurpose.SNMP_DEFAULT,
      invalidatedAt: null,
      keyGen: 4,
    });
    expect(ctx.tx.zoneSecret.create).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
    expect(result).toEqual({
      created: false,
      version: expect.objectContaining({ version: 5, kind: 'SNMP_V2C', createdBy: 'first@hydrahost.test' }),
    });
  });

  it.each([
    [
      'an unknown zone',
      (c: ReturnType<typeof build>) => c.prisma.zone.findUnique.mockResolvedValue(null),
      NotFoundException,
    ],
    [
      'a soft-deleted zone',
      (c: ReturnType<typeof build>) =>
        c.prisma.zone.findUnique.mockResolvedValue({ id: ZONE_ID, deletedAt: new Date() }),
      NotFoundException,
    ],
    [
      'dormant hub crypto',
      (c: ReturnType<typeof build>) => (c.zoneCryptoConfig.privateKey = null as never),
      ConflictException,
    ],
    [
      'an unenrolled zone',
      (c: ReturnType<typeof build>) => c.zoneCryptoRepository.findEnrollmentByZoneId.mockResolvedValue(null),
      ConflictException,
    ],
    [
      'a zone unenrolled under the lock',
      (c: ReturnType<typeof build>) => c.tx.$queryRaw.mockResolvedValue([]),
      ConflictException,
    ],
  ])('refuses %s without sealing or auditing', async (_label, arrange, expected) => {
    arrange(ctx);

    await expect(ctx.service.writeFor(ACTOR, ZONE_ID, INPUT)).rejects.toBeInstanceOf(expected);
    expect(ctx.tx.zoneSecret.create).not.toHaveBeenCalled();
    expect(ctx.audit.record).not.toHaveBeenCalled();
  });
});

describe('ZoneSecretService.getSnmpDefaultFor', () => {
  const V2C = { community: 'zone-comm' };
  const BRIDGE = { type: 'BRIDGE' as const, id: 'bridge-a' };

  async function sealedDefault(purpose: ZoneSecretPurpose, kind: DeviceSecretKind) {
    const ctx = build();
    await ctx.service.writeFor(ACTOR, ZONE_ID, { purpose, kind, secret: V2C, ifAbsent: false });
    const data = ctx.tx.zoneSecret.create.mock.calls[0]?.[0].data;
    if (!data) throw new Error('writeFor created no row');
    const stored = { ...data, zoneId: ZONE_ID, zoneKeyId: ENROLLMENT.id, keyGen: ENROLLMENT.generation, purpose };
    ctx.prisma.zoneSecret.findFirst.mockResolvedValue(stored);
    return ctx;
  }

  it("hands a PDU the zone's PDU default as a blob the bridge opens with the AAD it carries", async () => {
    const ctx = await sealedDefault(ZoneSecretPurpose.SNMP_PDU, DeviceSecretKind.SNMP_V2C);
    ctx.prisma.device.findUnique.mockResolvedValue({ zoneId: ZONE_ID, role: 'PDU' });

    const blob = await ctx.service.getSnmpDefaultFor('pdu-1', DeviceSecretKind.SNMP_V2C, BRIDGE);
    if (!blob) throw new Error('no zone default returned');
    const plaintext = open(
      ZONE_PRIV,
      derivePublicKey(ctx.zoneCryptoConfig.privateKey),
      Buffer.from(blob.ephPub, 'base64'),
      Buffer.from(blob.ciphertext, 'base64'),
      Buffer.from(blob.tag, 'base64'),
      deviceSecretAad({
        zoneId: blob.zoneId,
        zoneKeyId: blob.zoneKeyId,
        deviceId: blob.deviceId,
        purpose: blob.purpose,
        kind: blob.kind,
        keyGen: blob.keyGen,
      }),
    );

    expect(JSON.parse(plaintext.toString('utf8'))).toEqual(V2C);
    expect(ctx.audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({ zoneId: ZONE_ID, event: 'DISPATCH', zoneSecretPurpose: ZoneSecretPurpose.SNMP_PDU }),
    );
  });

  it.each([
    ['Switch', ZoneSecretPurpose.SNMP_SWITCH],
    ['NetworkSwitch', ZoneSecretPurpose.SNMP_SWITCH],
  ])('looks up the switch default for a %s', async (role, purpose) => {
    const ctx = await sealedDefault(purpose, DeviceSecretKind.SNMP_V2C);
    ctx.prisma.device.findUnique.mockResolvedValue({ zoneId: ZONE_ID, role });

    await ctx.service.getSnmpDefaultFor('sw-1', DeviceSecretKind.SNMP_V2C, BRIDGE);

    expect(ctx.prisma.zoneSecret.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { zoneId: ZONE_ID, purpose, invalidatedAt: null } }),
    );
  });

  it('returns nothing when the default is of the other kind, so the bridge falls through to its next kind', async () => {
    const ctx = await sealedDefault(ZoneSecretPurpose.SNMP_PDU, DeviceSecretKind.SNMP_V2C);
    ctx.prisma.device.findUnique.mockResolvedValue({ zoneId: ZONE_ID, role: 'PDU' });

    expect(await ctx.service.getSnmpDefaultFor('pdu-1', DeviceSecretKind.SNMP_V3, BRIDGE)).toBeNull();
  });

  it('has no default for a role the zone does not poll over SNMP', async () => {
    const ctx = await sealedDefault(ZoneSecretPurpose.SNMP_PDU, DeviceSecretKind.SNMP_V2C);
    ctx.prisma.device.findUnique.mockResolvedValue({ zoneId: ZONE_ID, role: 'Server' });

    expect(await ctx.service.getSnmpDefaultFor('srv-1', DeviceSecretKind.SNMP_V2C, BRIDGE)).toBeNull();
    expect(ctx.prisma.zoneSecret.findFirst).not.toHaveBeenCalled();
  });
});
