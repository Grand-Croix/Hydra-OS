import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import { Prisma } from '@repo/database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DevicePrimaryIpRecord } from '../device-primary-ip.record';

const DEVICE_ID = 'dev-1';
const iface = (deviceId = DEVICE_ID, deletedAt: Date | null = null) => ({ deviceId, deletedAt });

function deviceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: DEVICE_ID,
    supplierId: 'org-1',
    deletedAt: null,
    primaryIp4Id: null,
    primaryIp6Id: null,
    oobIpId: null,
    primaryIp4: null,
    primaryIp6: null,
    oobIp: null,
    ...overrides,
  };
}

function ipRow(id: string, address: string, overrides: Record<string, unknown> = {}) {
  return { id, address, interface: iface(), natInside: null, ...overrides };
}

describe('DevicePrimaryIpRecord.setForDevice', () => {
  const device = { findFirst: vi.fn(), update: vi.fn() };
  const ipAddress = { findMany: vi.fn() };
  let permissions: Set<string>;

  beforeEach(() => {
    vi.clearAllMocks();
    permissions = new Set(['device:read', 'device:update']);
    ActiveRecordRegistry.configureForTest({ device, ipAddress }, () => ({ organizationId: 'org-1', permissions }));
    device.findFirst.mockResolvedValue(deviceRow());
    device.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => deviceRow(data));
  });

  afterEach(() => ActiveRecordRegistry.configureForTest({}, null));

  it('sets all three slots when each address sits on the device', async () => {
    ipAddress.findMany.mockResolvedValue([
      ipRow('ip4', '10.0.0.5/24'),
      ipRow('ip6', '2001:db8::5/64'),
      ipRow('oob', '10.9.0.5/24'),
    ]);

    await DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { primaryIp4Id: 'ip4', primaryIp6Id: 'ip6', oobIpId: 'oob' });

    expect(device.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { primaryIp4Id: 'ip4', primaryIp6Id: 'ip6', oobIpId: 'oob' } }),
    );
  });

  it('rejects an IPv6 address in the primary IPv4 slot', async () => {
    ipAddress.findMany.mockResolvedValue([ipRow('ip6', '2001:db8::5/64')]);

    await expect(DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { primaryIp4Id: 'ip6' })).rejects.toThrow(
      new BadRequestException('2001:db8::5/64 is not an IPv4 address'),
    );
    expect(device.update).not.toHaveBeenCalled();
  });

  it('rejects an IPv4 address in the primary IPv6 slot', async () => {
    ipAddress.findMany.mockResolvedValue([ipRow('ip4', '10.0.0.5/24')]);

    await expect(DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { primaryIp6Id: 'ip4' })).rejects.toThrow(
      'is not an IPv6 address',
    );
  });

  it('accepts either family in the out-of-band slot', async () => {
    ipAddress.findMany.mockResolvedValue([ipRow('oob6', 'fd00::9/64')]);

    await DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { oobIpId: 'oob6' });

    expect(device.update).toHaveBeenCalledWith(expect.objectContaining({ data: { oobIpId: 'oob6' } }));
  });

  it('rejects an address on another device interface', async () => {
    ipAddress.findMany.mockResolvedValue([ipRow('ip4', '10.0.0.5/24', { interface: iface('dev-2') })]);

    await expect(DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { primaryIp4Id: 'ip4' })).rejects.toThrow(
      'is not assigned to this device',
    );
  });

  it('rejects an unassigned address', async () => {
    ipAddress.findMany.mockResolvedValue([ipRow('ip4', '10.0.0.5/24', { interface: null })]);

    await expect(DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { primaryIp4Id: 'ip4' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects an address on a deleted interface of the device', async () => {
    ipAddress.findMany.mockResolvedValue([ipRow('ip4', '10.0.0.5/24', { interface: iface(DEVICE_ID, new Date()) })]);

    await expect(DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { primaryIp4Id: 'ip4' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('accepts an outside address whose NAT inside address sits on the device', async () => {
    ipAddress.findMany.mockResolvedValue([
      ipRow('public', '203.0.113.5/32', { interface: null, natInside: { deletedAt: null, interface: iface() } }),
    ]);

    await DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { primaryIp4Id: 'public' });

    expect(device.update).toHaveBeenCalledWith(expect.objectContaining({ data: { primaryIp4Id: 'public' } }));
  });

  it('rejects an unknown or deleted address', async () => {
    ipAddress.findMany.mockResolvedValue([]);

    await expect(DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { primaryIp4Id: 'gone' })).rejects.toThrow(
      'IP address gone not found',
    );
    expect(ipAddress.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ['gone'] }, deletedAt: null } }),
    );
  });

  it('clears a slot on null and keeps omitted slots without loading addresses', async () => {
    device.findFirst.mockResolvedValue(deviceRow({ primaryIp4Id: 'ip4', oobIpId: 'oob' }));

    await DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { primaryIp4Id: null });

    expect(ipAddress.findMany).not.toHaveBeenCalled();
    expect(device.update).toHaveBeenCalledWith(expect.objectContaining({ data: { primaryIp4Id: null } }));
  });

  it('maps a unique-index violation to a 409', async () => {
    ipAddress.findMany.mockResolvedValue([ipRow('ip4', '10.0.0.5/24')]);
    device.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' }),
    );

    await expect(DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { primaryIp4Id: 'ip4' })).rejects.toThrow(
      ConflictException,
    );
  });

  it('returns 404 for a device outside the caller supplier scope', async () => {
    device.findFirst.mockResolvedValue(null);

    await expect(DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { primaryIp4Id: null })).rejects.toThrow(
      NotFoundException,
    );
    expect(device.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: DEVICE_ID, supplierId: 'org-1', deletedAt: null }),
      }),
    );
  });

  it('requires device:update', async () => {
    permissions = new Set(['device:read']);

    await expect(DevicePrimaryIpRecord.setForDevice(DEVICE_ID, { primaryIp4Id: null })).rejects.toThrow(
      ForbiddenException,
    );
    expect(device.findFirst).not.toHaveBeenCalled();
  });
});

describe('DevicePrimaryIpRecord.primaryIps', () => {
  it('nests VRF and zone and hides a soft-deleted address', () => {
    const record = DevicePrimaryIpRecord.fromRow(
      deviceRow({
        primaryIp4: {
          id: 'ip4',
          address: '10.0.0.5/24',
          deletedAt: null,
          vrf: { id: 'vrf-1', name: 'prod', zone: { id: 'z-1', name: 'DEN1' } },
        },
        primaryIp6: { id: 'ip6', address: '2001:db8::5/64', deletedAt: null, vrf: null },
        oobIp: { id: 'oob', address: '10.9.0.5/24', deletedAt: new Date(), vrf: null },
      }),
    );

    expect(record.primaryIps).toEqual({
      primaryIp4: {
        id: 'ip4',
        address: '10.0.0.5/24',
        vrf: { id: 'vrf-1', name: 'prod' },
        zone: { id: 'z-1', name: 'DEN1' },
      },
      primaryIp6: { id: 'ip6', address: '2001:db8::5/64', vrf: null, zone: null },
      oobIp: null,
    });
  });
});
