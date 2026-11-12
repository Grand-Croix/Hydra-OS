import { ConflictException, HttpStatus } from '@nestjs/common';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MaintenanceGateService } from '../maintenance-gate.service';

const DEVICE_ID = 'device-1';
const ZONE_ID = 'zone-1';

function makePrisma() {
  return {
    device: { findUnique: vi.fn().mockResolvedValue({ zoneId: ZONE_ID }) },
    deviceMaintenance: { findFirst: vi.fn().mockResolvedValue(null) },
    zoneMaintenance: { findFirst: vi.fn().mockResolvedValue(null) },
  };
}

describe('MaintenanceGateService.assertDeviceNotUnderMaintenance', () => {
  let prisma: ReturnType<typeof makePrisma>;
  let service: MaintenanceGateService;

  beforeEach(() => {
    prisma = makePrisma();
    service = new MaintenanceGateService(prisma as unknown as PrismaClient);
  });

  async function rejection(): Promise<ConflictException> {
    const error: unknown = await service.assertDeviceNotUnderMaintenance(DEVICE_ID).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    if (!(error instanceof ConflictException)) throw new Error('expected maintenance rejection');
    return error;
  }

  it('resolves when neither the device nor its zone has an active window', async () => {
    await expect(service.assertDeviceNotUnderMaintenance(DEVICE_ID)).resolves.toBeUndefined();
    expect(prisma.deviceMaintenance.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deviceId: DEVICE_ID, disabledAt: null } }),
    );
    expect(prisma.zoneMaintenance.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { zoneId: ZONE_ID, disabledAt: null } }),
    );
  });

  it('throws 409 with the device window message', async () => {
    prisma.deviceMaintenance.findFirst.mockResolvedValue({ message: 'Replacing a DIMM' });
    const error = await rejection();
    expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(error.message).toBe('Replacing a DIMM');
  });

  it('throws 409 when only the zone has an active window', async () => {
    prisma.zoneMaintenance.findFirst.mockResolvedValue({ message: 'Planned power work' });
    const error = await rejection();
    expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(error.message).toBe('Planned power work');
  });

  it('prefers the device message over the zone message', async () => {
    prisma.deviceMaintenance.findFirst.mockResolvedValue({ message: 'Device note' });
    prisma.zoneMaintenance.findFirst.mockResolvedValue({ message: 'Zone note' });
    expect((await rejection()).message).toBe('Device note');
  });

  it('falls back to the zone message when the device window has none', async () => {
    prisma.deviceMaintenance.findFirst.mockResolvedValue({ message: null });
    prisma.zoneMaintenance.findFirst.mockResolvedValue({ message: 'Zone note' });
    expect((await rejection()).message).toBe('Zone note');
  });

  it('uses a device fallback message when no window carries one', async () => {
    prisma.deviceMaintenance.findFirst.mockResolvedValue({ message: null });
    expect((await rejection()).message).toBe('This server is under maintenance');
  });

  it('uses a data center fallback message for a message-less zone window', async () => {
    prisma.zoneMaintenance.findFirst.mockResolvedValue({ message: null });
    expect((await rejection()).message).toBe('This data center is under maintenance');
  });

  it('skips the zone lookup for a device with no zone', async () => {
    prisma.device.findUnique.mockResolvedValue({ zoneId: null });
    await expect(service.assertDeviceNotUnderMaintenance(DEVICE_ID)).resolves.toBeUndefined();
    expect(prisma.zoneMaintenance.findFirst).not.toHaveBeenCalled();
  });

  it('never surfaces the internal reason', async () => {
    prisma.deviceMaintenance.findFirst.mockResolvedValue({ message: null });
    await rejection();
    const [deviceArgs] = prisma.deviceMaintenance.findFirst.mock.calls[0];
    expect(deviceArgs.select).toEqual({ message: true });
    const [zoneArgs] = prisma.zoneMaintenance.findFirst.mock.calls[0];
    expect(zoneArgs.select).toEqual({ message: true });
  });
});

describe('MaintenanceGateService.activeWindowMessage', () => {
  let prisma: ReturnType<typeof makePrisma>;
  let service: MaintenanceGateService;

  beforeEach(() => {
    prisma = makePrisma();
    service = new MaintenanceGateService(prisma as unknown as PrismaClient);
  });

  it('returns null when neither the device nor its zone has an active window', async () => {
    await expect(service.activeWindowMessage(DEVICE_ID)).resolves.toBeNull();
  });

  it('returns the zone window message without throwing', async () => {
    prisma.zoneMaintenance.findFirst.mockResolvedValue({ message: 'Planned power work' });
    await expect(service.activeWindowMessage(DEVICE_ID)).resolves.toBe('Planned power work');
  });

  it('propagates a lookup failure', async () => {
    prisma.deviceMaintenance.findFirst.mockRejectedValue(new Error('db down'));
    await expect(service.activeWindowMessage(DEVICE_ID)).rejects.toThrow('db down');
  });
});
