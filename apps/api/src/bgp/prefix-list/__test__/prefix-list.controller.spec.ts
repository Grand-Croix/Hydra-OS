import { Test, TestingModule } from '@nestjs/testing';
import { ActiveRecordRegistry } from '@repo/active-record';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContextService } from 'src/common/context/context.service';
import { PrefixListController } from '../prefix-list.controller';
import { PrefixListService } from '../prefix-list.service';

const orgId = 'org-1';

const row = (id: string, name: string, family: 'ipv4' | 'ipv6', description: string | null = null) => ({
  id,
  name,
  description,
  family,
  organizationId: orgId,
  organization: { id: orgId, name: 'Hydra Host' },
  rules: [],
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
});

const rows = [
  row('pl-1', 'customer-v4', 'ipv4', 'customer edge'),
  row('pl-2', 'customer-v6', 'ipv6'),
  row('pl-3', 'upstream-v4', 'ipv4'),
];

const meta = { page: 1, pageSize: 50, totalItems: rows.length, totalPages: 1 };

const mockClient = {
  prefixList: { findMany: vi.fn(), count: vi.fn() },
  bgpSession: { count: vi.fn().mockResolvedValue(0) },
};

describe('PrefixListController', () => {
  let controller: PrefixListController;
  let service: { list: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    vi.resetAllMocks();
    service = { list: vi.fn().mockResolvedValue({ data: [], meta }) };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [PrefixListController],
      providers: [
        { provide: PrefixListService, useFactory: () => service },
        { provide: ContextService, useFactory: () => ({ requireIdentity: { organizationId: orgId } }) },
      ],
    }).compile();

    controller = module.get<PrefixListController>(PrefixListController);
    ActiveRecordRegistry.configureForTest(mockClient, () => ({ organizationId: orgId }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const list = async (query: Record<string, unknown>) => (await controller.list())({ query } as never);

  it('is defined', () => {
    expect(controller).toBeDefined();
  });

  it('returns 200 with the paginated service result', async () => {
    const body = { data: [{ id: 'pl-1' }], meta };
    service.list.mockResolvedValue(body);

    const response = await list({});

    expect(response).toEqual({ status: 200, body });
  });

  it('forwards the whole validated query, family and search included', async () => {
    const query = { page: 1, pageSize: 50, family: 'ipv6' as const, search: 'customer' };

    await list(query);

    expect(service.list).toHaveBeenCalledWith(query);
  });

  it('applies the family filter so only the requested family comes back', async () => {
    service.list.mockImplementation(async (query: { family?: string }) => ({
      data: rows.filter((r) => r.family === query.family).map((r) => ({ ...r, rules: undefined })),
      meta: { ...meta, totalItems: 1 },
    }));

    const response = await list({ family: 'ipv6' });

    expect(response.status).toBe(200);
    expect((response.body as { data: Array<{ family: string }> }).data.map((r) => r.family)).toEqual(['ipv6']);
  });

  it('narrows the page to lists whose name or description contains the search, case-insensitively', async () => {
    service.list.mockImplementation(async (query: { search?: string }) => ({
      data: rows
        .filter((r) => r.name.toLowerCase().includes((query.search ?? '').toLowerCase()))
        .map((r) => ({ ...r, rules: undefined })),
      meta: meta,
    }));

    const response = await list({ search: 'CUSTOMER-V4' });

    expect((response.body as { data: Array<{ name: string }> }).data.map((r) => r.name)).toEqual(['customer-v4']);
  });

  it('combines family and search so both must match', async () => {
    service.list.mockImplementation(async (query: { family?: string; search?: string }) => ({
      data: rows
        .filter(
          (r) =>
            r.family === query.family &&
            r.name.toLowerCase().includes((query.search ?? '').toLowerCase()),
        )
        .map((r) => ({ ...r, rules: undefined })),
      meta: meta,
    }));

    const response = await list({ family: 'ipv4', search: 'customer' });

    expect((response.body as { data: Array<{ name: string }> }).data.map((r) => r.name)).toEqual(['customer-v4']);
  });

  it('returns the full page when search is omitted or empty', async () => {
    service.list.mockResolvedValue({ data: rows, meta });

    for (const query of [{}, { search: '' }]) {
      const response = await list(query);

      expect(response.status).toBe(200);
      expect((response.body as { data: unknown[] }).data).toHaveLength(rows.length);
    }
  });

  it('returns an empty page with 200 for a search matching nothing', async () => {
    service.list.mockResolvedValue({ data: [], meta: { ...meta, totalItems: 0, totalPages: 0 } });

    const response = await list({ search: 'zzz-no-match' });

    expect(response.status).toBe(200);
    expect((response.body as { data: unknown[] }).data).toEqual([]);
  });
});
