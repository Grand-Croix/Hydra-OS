import { Test } from '@nestjs/testing';
import { zoneTelegrafConfigSchema } from '@repo/monitoring-common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TargetRegistry } from '../../telegraf/target-registry';
import type { OwnedDevice } from '../../telegraf/telegraf-config-renderer.service';
import { DeviceSensorsController } from '../device-sensors.controller';
import { DeviceSensorsService } from '../device-sensors.service';

const collect = vi.fn();
const tierOf = vi.fn();
let controller: DeviceSensorsController;
let registry: TargetRegistry;

function makeReply() {
  return {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    send(payload: unknown) {
      this.body = payload;
      return Promise.resolve();
    },
  };
}

function asRequest(body: unknown): FastifyRequest {
  return { body } as unknown as FastifyRequest;
}

beforeEach(async () => {
  collect.mockReset();
  tierOf.mockReset();
  const moduleRef = await Test.createTestingModule({
    controllers: [DeviceSensorsController],
    providers: [{ provide: DeviceSensorsService, useValue: { collect, tierOf } }, TargetRegistry],
  }).compile();
  controller = moduleRef.get(DeviceSensorsController);
  registry = moduleRef.get(TargetRegistry);
});

describe('DeviceSensorsController', () => {
  it('returns 400 on an invalid request body', async () => {
    const reply = makeReply();
    await controller.collect(asRequest({}), reply as unknown as FastifyReply);

    expect(reply.statusCode).toBe(400);
    expect(collect).not.toHaveBeenCalled();
  });

  it('reports bmc_auth_ok=1 alongside the points when auth is not rejected', async () => {
    collect.mockResolvedValue({ points: { temperature_celsius: 42 }, authRejected: false });
    const reply = makeReply();
    await controller.collect(asRequest({ device_id: 'srv1', group: 'sensors' }), reply as unknown as FastifyReply);

    expect(collect).toHaveBeenCalledWith('srv1', 'server', 'sensors');
    expect(reply.statusCode).toBe(200);
    expect(reply.body).toEqual({ temperature_celsius: 42, status: { bmc_auth_ok: 1 } });
  });

  it('reports bmc_auth_ok=0 when the collector saw an auth rejection', async () => {
    collect.mockResolvedValue({ points: {}, authRejected: true });
    const reply = makeReply();
    await controller.collect(asRequest({ device_id: 'srv1' }), reply as unknown as FastifyReply);

    expect(reply.statusCode).toBe(200);
    expect(reply.body).toEqual({ status: { bmc_auth_ok: 0 } });
  });

  describe('states', () => {
    const device = (device_id: string, kind: string): OwnedDevice => ({
      device_id,
      kind,
      pdu_profile: null,
      bmc_ip: '10.0.0.1',
      address_families: ['ipmi'],
      icmp_addresses: {},
    });

    const PAUSED_ZONE = {
      intervalsSeconds: {
        icmp: null,
        chassis_status: null,
        sensors: null,
        health: null,
        inventory: null,
        pdu_snmp: null,
        cdu: null,
      },
      scrapeTimeoutSeconds: null,
      snmpTimeoutSeconds: null,
      pingCount: null,
      addendum: null,
      pausedDeviceIds: ['off'],
    };

    it('reports the tier of monitored servers, CDUs, PDUs and switches, and nothing for an untracked kind', () => {
      registry.replaceAll([
        device('srv', 'server'),
        device('cdu', 'cdu'),
        device('pdu', 'pdu'),
        device('sw', 'switch'),
        device('rack', 'rack-brush'),
        device('off', 'server'),
      ]);
      registry.setZoneConfig({ config: zoneTelegrafConfigSchema.parse(PAUSED_ZONE), addendum: null });
      tierOf.mockImplementation((id: string) => (id === 'srv' ? 'suspended' : 'unauthorized'));

      expect(controller.states()).toEqual({
        devices: { srv: 'suspended', cdu: 'unauthorized', pdu: 'unauthorized', sw: 'unauthorized' },
      });
    });

    it('leaves out a device with no outcome yet, so the hub shows it as unknown rather than ok', () => {
      registry.replaceAll([device('new', 'server'), device('seen', 'server')]);
      tierOf.mockImplementation((id: string) => (id === 'seen' ? 'full' : null));

      expect(controller.states()).toEqual({ devices: { seen: 'full' } });
    });
  });
});
