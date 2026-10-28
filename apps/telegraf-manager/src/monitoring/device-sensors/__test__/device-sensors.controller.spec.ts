import { Test } from '@nestjs/testing';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeviceSensorsController } from '../device-sensors.controller';
import { DeviceSensorsService } from '../device-sensors.service';

const collect = vi.fn();
let controller: DeviceSensorsController;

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
  const moduleRef = await Test.createTestingModule({
    controllers: [DeviceSensorsController],
    providers: [{ provide: DeviceSensorsService, useValue: { collect } }],
  }).compile();
  controller = moduleRef.get(DeviceSensorsController);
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
});
