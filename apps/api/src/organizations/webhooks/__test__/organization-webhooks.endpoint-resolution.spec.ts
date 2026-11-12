// Proves create/update resolve the endpoint hostname and reject private or unresolvable results at save time.
// dns is mocked so the real assertSafeDeliveryUrl classifies the answers; no test reaches real DNS.
import { ForbiddenException, HttpException, HttpStatus } from '@nestjs/common';
import { OrganizationMembershipRole } from '@repo/database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  resolve4: vi.fn(),
  resolve6: vi.fn(),
}));
vi.mock('dns', () => ({ promises: { resolve4: h.resolve4, resolve6: h.resolve6 } }));

import type { ContextService } from 'src/common/context/context.service';
import type { EventLogService } from 'src/event-log/event-log.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import type { WebhookDeliveryService } from 'src/webhook/webhook-delivery.service';
import type { WebhookService } from 'src/webhook/webhook.service';
import type { CreateWebhookDTO, UpdateWebhookDTO } from 'src/webhook/webhook.types';
import { OrganizationWebhooksService } from '../organization-webhooks.service';

const { Admin, Member } = OrganizationMembershipRole;

const PRIVATE_MESSAGE =
  'Endpoint must be a public HTTPS URL — private IPs, localhost, and non-HTTPS schemes are not allowed';

const dnsErr = (code: string) => Object.assign(new Error(code), { code });

function build(callerRole: OrganizationMembershipRole = Admin) {
  const row = {
    id: 'wh-1',
    endpoint: 'https://old.example.com/hook',
    description: null,
    events: [],
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    secret: 's',
  };
  const create = vi.fn().mockResolvedValue(row);
  const update = vi.fn().mockResolvedValue(row);
  const findOne = vi.fn().mockResolvedValue({ ...row, organizationId: 'org-1' });

  const ctx = {
    role: callerRole,
    organizationId: 'org-1',
    requestId: 'req-1',
    requirePermission: vi.fn((resource: string, action: string) => {
      if (callerRole === Member && action !== 'read') {
        throw new ForbiddenException(`missing permission ${resource}:${action}`);
      }
    }),
    actorFields: vi.fn().mockReturnValue({}),
    requestFields: vi.fn().mockReturnValue({}),
    finalizeIntents: vi.fn(),
  } as unknown as ContextService;

  const eventLog = { recordInTransaction: vi.fn() } as unknown as EventLogService;
  const transaction = vi.fn((fn: (tx: unknown) => unknown) => fn({}));
  const prisma = { $transaction: transaction } as unknown as PrismaClient;
  const webhookService = { create, update, findOne } as unknown as WebhookService;

  const service = new OrganizationWebhooksService(ctx, webhookService, {} as WebhookDeliveryService, eventLog, prisma);
  return { service, create, update, transaction };
}

const createDto = (endpoint: string) => ({ endpoint, events: [] }) as unknown as CreateWebhookDTO;
const updateDto = (endpoint: string) => ({ endpoint, events: [], isActive: true }) as unknown as UpdateWebhookDTO;

async function expectBadRequest(promise: Promise<unknown>, message: string) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(HttpException);
  expect(error).toMatchObject({ message });
  expect(error instanceof HttpException && error.getStatus()).toBe(HttpStatus.BAD_REQUEST);
}

beforeEach(() => {
  vi.stubEnv('BROKKR_SANDBOX', '');
  h.resolve4.mockReset().mockRejectedValue(dnsErr('ENODATA'));
  h.resolve6.mockReset().mockRejectedValue(dnsErr('ENODATA'));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('webhook endpoint resolution at save time', () => {
  it('rejects creating a wildcard-DNS host that resolves to loopback', async () => {
    const { service, create, transaction } = build();
    h.resolve4.mockResolvedValue(['127.0.0.1']);
    await expectBadRequest(service.createWebhook(createDto('https://127.0.0.1.nip.io/x')), PRIVATE_MESSAGE);
    expect(create).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects creating a wildcard-DNS host that resolves to RFC1918 space', async () => {
    const { service, create, transaction } = build();
    h.resolve4.mockResolvedValue(['10.0.0.1']);
    await expectBadRequest(service.createWebhook(createDto('https://10.0.0.1.nip.io/chaos')), PRIVATE_MESSAGE);
    expect(create).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects creating a host whose only AAAA record is a ULA address', async () => {
    const { service, create } = build();
    h.resolve6.mockResolvedValue(['fd00::1']);
    await expectBadRequest(service.createWebhook(createDto('https://v6only.example.com/x')), PRIVATE_MESSAGE);
    expect(create).not.toHaveBeenCalled();
  });

  it('creates a webhook whose host resolves to a public address', async () => {
    const { service, create } = build();
    h.resolve4.mockResolvedValue(['93.184.216.34']);
    await expect(service.createWebhook(createDto('https://public.example.com/x'))).resolves.toBeDefined();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('rejects creating a host that does not resolve, naming the host', async () => {
    const { service, create } = build();
    h.resolve4.mockRejectedValue(dnsErr('ENOTFOUND'));
    h.resolve6.mockRejectedValue(dnsErr('ENOTFOUND'));
    await expectBadRequest(
      service.createWebhook(createDto('https://nope.example.com/x')),
      'Endpoint hostname "nope.example.com" could not be resolved',
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('accepts the save when DNS fails transiently, leaving delivery to re-validate', async () => {
    const { service, create } = build();
    h.resolve4.mockRejectedValue(dnsErr('ETIMEOUT'));
    h.resolve6.mockRejectedValue(dnsErr('ETIMEOUT'));
    await expect(service.createWebhook(createDto('https://flaky.example.com/x'))).resolves.toBeDefined();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('rejects updating to a changed endpoint that resolves to loopback', async () => {
    const { service, update, transaction } = build();
    h.resolve4.mockResolvedValue(['127.0.0.1']);
    await expectBadRequest(service.updateWebhook('wh-1', updateDto('https://127.0.0.1.nip.io/x')), PRIVATE_MESSAGE);
    expect(update).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('updates without resolving when the endpoint is unchanged, so a webhook with broken DNS stays editable', async () => {
    const { service, update } = build();
    await expect(service.updateWebhook('wh-1', updateDto('https://old.example.com/hook'))).resolves.toBeDefined();
    expect(h.resolve4).not.toHaveBeenCalled();
    expect(h.resolve6).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('rejects an unauthorized caller before any DNS lookup', async () => {
    const { service } = build(Member);
    h.resolve4.mockResolvedValue(['127.0.0.1']);
    await expect(service.createWebhook(createDto('https://127.0.0.1.nip.io/x'))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(h.resolve4).not.toHaveBeenCalled();
  });

  it('skips resolution in sandbox, mirroring delivery which makes no outbound call there', async () => {
    vi.stubEnv('BROKKR_SANDBOX', 'true');
    const { service, create } = build();
    h.resolve4.mockResolvedValue(['127.0.0.1']);
    await expect(service.createWebhook(createDto('https://127.0.0.1.nip.io/x'))).resolves.toBeDefined();
    expect(h.resolve4).not.toHaveBeenCalled();
    expect(h.resolve6).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('still rejects a literal private IP in sandbox', async () => {
    vi.stubEnv('BROKKR_SANDBOX', 'true');
    const { service, create } = build();
    await expect(service.createWebhook(createDto('https://10.0.0.5/x'))).rejects.toBeInstanceOf(HttpException);
    expect(create).not.toHaveBeenCalled();
  });
});
