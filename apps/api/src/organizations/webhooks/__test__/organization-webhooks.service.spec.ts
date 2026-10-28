import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { OrganizationMembershipRole } from '@repo/database';
import { describe, expect, it, vi } from 'vitest';
import type { ContextService } from '../../../common/context/context.service';
import type { EventLogService } from '../../../event-log/event-log.service';
import type { PrismaClient } from '../../../prisma/prisma.client';
import type { WebhookDeliveryService } from '../../../webhook/webhook-delivery.service';
import type { WebhookService } from '../../../webhook/webhook.service';
import type { CreateWebhookDTO, UpdateWebhookDTO } from '../../../webhook/webhook.types';
import { OrganizationWebhooksService } from '../organization-webhooks.service';

const { Admin, Member } = OrganizationMembershipRole;

function build(callerRole: OrganizationMembershipRole) {
  const create = vi.fn().mockResolvedValue({
    id: 'wh-1',
    endpoint: 'https://example.com/hook',
    description: null,
    events: [],
    isActive: true,
    createdAt: new Date(),
    secret: 's',
  });
  const update = vi.fn().mockResolvedValue({
    id: 'wh-1',
    endpoint: 'https://example.com/hook',
    description: null,
    events: [],
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const remove = vi.fn().mockResolvedValue(undefined);
  const findOne = vi
    .fn()
    .mockResolvedValue({ id: 'wh-1', organizationId: 'org-1', isActive: false, webhookId: 'wh-1' });
  const retryDelivery = vi.fn().mockResolvedValue({ success: true });
  const getDeliveryDetails = vi.fn().mockResolvedValue({ webhookId: 'wh-1' });

  const ctx = {
    role: callerRole,
    organizationId: 'org-1',
    requestId: 'req-1',
    requirePermission: vi.fn((resource: string, action: string) => {
      if (callerRole === Member && action !== 'read') {
        throw new ForbiddenException(`missing permission ${resource}:${action}`);
      }
    }),
    actorFields: vi.fn().mockReturnValue({
      actorType: 'UI',
      actorId: 'u-1',
      actorLabel: 'admin@example.com',
      apiKeyId: null,
      apiKeyLabel: null,
    }),
    requestFields: vi.fn().mockReturnValue({ method: null, path: null, ipAddress: null, userAgent: null }),
    finalizeIntents: vi.fn(),
  } as unknown as ContextService;

  const eventLog = { recordInTransaction: vi.fn() } as unknown as EventLogService;
  const prisma = {
    $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn({})),
  } as unknown as PrismaClient;

  const webhookService = { create, update, remove, findOne } as unknown as WebhookService;
  const webhookDeliveryService = {
    retryDelivery,
    getDeliveryDetails,
  } as unknown as WebhookDeliveryService;

  const service = new OrganizationWebhooksService(ctx, webhookService, webhookDeliveryService, eventLog, prisma);
  return { service, create, update, remove, retryDelivery, findOne, getDeliveryDetails };
}

const createDto = { endpoint: 'https://example.com/hook', events: [] } as unknown as CreateWebhookDTO;
const updateDto = {
  endpoint: 'https://example.com/hook',
  events: [],
  isActive: true,
} as unknown as UpdateWebhookDTO;

describe('OrganizationWebhooksService role enforcement', () => {
  it('rejects a Member creating a webhook', async () => {
    const { service, create } = build(Member);
    await expect(service.createWebhook(createDto)).rejects.toBeInstanceOf(ForbiddenException);
    expect(create).not.toHaveBeenCalled();
  });

  it('allows an Admin creating a webhook', async () => {
    const { service, create } = build(Admin);
    await expect(service.createWebhook(createDto)).resolves.toBeDefined();
    expect(create).toHaveBeenCalled();
  });

  it('rejects a Member updating a webhook', async () => {
    const { service, update } = build(Member);
    await expect(service.updateWebhook('wh-1', updateDto)).rejects.toBeInstanceOf(ForbiddenException);
    expect(update).not.toHaveBeenCalled();
  });

  it('allows an Admin updating a webhook', async () => {
    const { service, update } = build(Admin);
    await expect(service.updateWebhook('wh-1', updateDto)).resolves.toBeDefined();
    expect(update).toHaveBeenCalled();
  });

  it('rejects a Member deleting a webhook', async () => {
    const { service, remove } = build(Member);
    await expect(service.deleteWebhook('wh-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(remove).not.toHaveBeenCalled();
  });

  it('allows an Admin deleting a webhook', async () => {
    const { service, remove } = build(Admin);
    await service.deleteWebhook('wh-1');
    expect(remove).toHaveBeenCalled();
  });

  it('rejects a Member retrying a delivery', async () => {
    const { service, retryDelivery } = build(Member);
    await expect(service.retryDelivery('del-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(retryDelivery).not.toHaveBeenCalled();
  });

  it('allows an Admin retrying a delivery', async () => {
    const { service, retryDelivery } = build(Admin);
    await expect(service.retryDelivery('del-1')).resolves.toBeDefined();
    expect(retryDelivery).toHaveBeenCalled();
  });
});

describe('OrganizationWebhooksService organization scoping', () => {
  it('looks up webhooks and deliveries inside the caller organization', async () => {
    const { service, findOne, getDeliveryDetails } = build(Admin);
    await service.getWebhook('wh-1');
    await service.updateWebhook('wh-1', updateDto);
    await service.deleteWebhook('wh-1');
    await service.retryDelivery('del-1');
    expect(findOne.mock.calls).toEqual([
      ['wh-1', 'org-1'],
      ['wh-1', 'org-1'],
      ['wh-1', 'org-1'],
      ['wh-1', 'org-1'],
    ]);
    expect(getDeliveryDetails).toHaveBeenCalledWith('del-1', 'org-1');
  });

  it("answers another organization's webhook with not found and changes nothing", async () => {
    const { service, findOne, getDeliveryDetails, update, remove, retryDelivery } = build(Admin);
    findOne.mockRejectedValue(new NotFoundException('Webhook not found'));
    getDeliveryDetails.mockRejectedValue(new NotFoundException('Delivery not found'));
    await expect(service.getWebhook('wh-2')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.updateWebhook('wh-2', updateDto)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.deleteWebhook('wh-2')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.retryDelivery('del-2')).rejects.toBeInstanceOf(NotFoundException);
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(retryDelivery).not.toHaveBeenCalled();
  });
});
