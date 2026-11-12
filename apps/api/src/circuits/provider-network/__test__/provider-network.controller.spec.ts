import { Test, TestingModule } from '@nestjs/testing';
import { ActiveRecordRegistry } from '@repo/active-record';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContextService } from 'src/common/context/context.service';
import { ProviderNetworkController } from '../provider-network.controller';
import { ProviderNetworkService } from '../provider-network.service';

const providerA = 'provider-a';
const providerB = 'provider-b';

const row = (id: string, name: string, providerId: string, description: string | null = null) => ({
  id,
  name,
  description,
  comments: null,
  providerId,
  provider: { id: providerId, name: providerId === providerA ? 'Cogent' : 'Zayo' },
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
});

const rows = [
  row('pn-1', 'cogent-mpls', providerA, 'Core MPLS backbone'),
  row('pn-2', 'cogent-metro', providerA),
  row('pn-3', 'zayo-transit', providerB),
];

const meta = { page: 1, pageSize: 50, totalItems: rows.length, totalPages: 1 };

describe('ProviderNetworkController', () => {
  let controller: ProviderNetworkController;
  let service: { list: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    vi.resetAllMocks();
    service = { list: vi.fn().mockResolvedValue({ data: [], meta }) };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ProviderNetworkController],
      providers: [
        { provide: ProviderNetworkService, useFactory: () => service },
        { provide: ContextService, useFactory: () => ({ requireIdentity: { organizationId: 'org-1' } }) },
      ],
    }).compile();

    controller = module.get<ProviderNetworkController>(ProviderNetworkController);
    // Provider networks are not tenant-scoped: the registry context only needs to exist.
    ActiveRecordRegistry.configureForTest({}, () => ({ organizationId: 'org-1', system: true }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const list = async (query: Record<string, unknown>) => (await controller.list())({ query } as never);

  it('is defined', () => {
    expect(controller).toBeDefined();
  });

  it('returns 200 with the paginated service result', async () => {
    const body = { data: [{ id: 'pn-1' }], meta };
    service.list.mockResolvedValue(body);

    const response = await list({});

    expect(response).toEqual({ status: 200, body });
  });

  it('forwards the whole validated query, providerId and search included', async () => {
    const query = { page: 1, pageSize: 50, providerId: providerA, search: 'mpls' };

    await list(query);

    expect(service.list).toHaveBeenCalledWith(query);
  });

  it('narrows the page to networks whose name or description contains the search, case-insensitively', async () => {
    service.list.mockImplementation(async (query: { search?: string }) => ({
      data: rows.filter(
        (r) =>
          r.name.toLowerCase().includes((query.search ?? '').toLowerCase()) ||
          r.description?.toLowerCase().includes((query.search ?? '').toLowerCase()),
      ),
      meta,
    }));

    const byName = await list({ search: 'COGENT-METRO' });
    expect((byName.body as { data: Array<{ name: string }> }).data.map((r) => r.name)).toEqual(['cogent-metro']);

    const byDescription = await list({ search: 'mpls' });
    expect((byDescription.body as { data: Array<{ name: string }> }).data.map((r) => r.name)).toEqual(['cogent-mpls']);
  });

  it('combines providerId and search so both must match', async () => {
    service.list.mockImplementation(async (query: { providerId?: string; search?: string }) => ({
      data: rows.filter(
        (r) =>
          r.providerId === query.providerId &&
          r.name.toLowerCase().includes((query.search ?? '').toLowerCase()),
      ),
      meta,
    }));

    const response = await list({ providerId: providerB, search: 'cogent' });

    expect((response.body as { data: unknown[] }).data).toEqual([]);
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
