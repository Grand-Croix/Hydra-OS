import { ActiveRecordRegistry } from '@repo/active-record';
import { CableSide, CableStatus, CableTerminationType } from '@repo/database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CableRecord } from '../cable.record';
import { CableService } from '../cable.service';

vi.mock('@repo/device-domain', () => ({
  resolveCableEnds: vi.fn(async () => () => ({ a: null, b: null, terminationCount: 0, typeMismatch: false })),
}));

const CABLE_ID = 'cable-1';

function persistedCable(overrides: Partial<CableRecord['data']> = {}): CableRecord {
  return CableRecord.fromRow({
    id: CABLE_ID,
    type: null,
    status: CableStatus.CONNECTED,
    label: 'C-1',
    color: null,
    length: null,
    lengthUnit: null,
    description: null,
    cableDetails: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  });
}

describe('CableService audit log', () => {
  const contextService = {
    organizationId: 'org-1',
    buildAuditPayload: vi.fn(() => ({
      triggeredBy: 'u1',
      triggeredByEmail: 'ops@example.com',
      organizationId: 'org-1',
    })),
  };
  const logger = { log: vi.fn(), warn: vi.fn() };
  const tagAssignments = { tagsByObject: vi.fn(async () => new Map()) };
  let service: CableService;

  beforeEach(() => {
    vi.clearAllMocks();
    ActiveRecordRegistry.configureForTest({}, () => ({ organizationId: 'org-1', permissions: new Set() }));
    service = new CableService(contextService as never, tagAssignments as never, logger as never);
    vi.spyOn(CableRecord, 'findByIdOrThrow').mockResolvedValue(persistedCable());
  });

  afterEach(() => vi.restoreAllMocks());

  it('logs the actor when a cable is created', async () => {
    vi.spyOn(CableRecord, 'createWithTerminations').mockResolvedValue(persistedCable());

    await service.create({ terminations: [] });

    expect(contextService.buildAuditPayload).toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(expect.stringMatching(/Cable cable-1 created .*actor=ops@example\.com/));
  });

  it('logs the new status when a cable is updated', async () => {
    vi.spyOn(CableRecord, 'updateById').mockResolvedValue(persistedCable({ status: CableStatus.PLANNED }));

    await service.update(CABLE_ID, { status: CableStatus.PLANNED });

    expect(logger.log).toHaveBeenCalledWith(
      expect.stringMatching(/Cable cable-1 updated .*status=PLANNED.*actor=ops@example\.com/),
    );
  });

  it('logs the side and port when a cable end is connected', async () => {
    vi.spyOn(CableRecord, 'setTermination').mockResolvedValue(undefined);

    await service.setTermination(CABLE_ID, CableSide.B, { type: CableTerminationType.INTERFACE, id: 'if-2' });

    expect(CableRecord.setTermination).toHaveBeenCalledWith(
      CABLE_ID,
      CableSide.B,
      { terminationType: CableTerminationType.INTERFACE, terminationId: 'if-2' },
      'org-1',
    );
    expect(logger.log).toHaveBeenCalledWith(
      expect.stringMatching(/Cable cable-1 side B connected \| INTERFACE:if-2 .*actor=ops@example\.com/),
    );
  });

  it('logs the actor when a cable is deleted', async () => {
    vi.spyOn(CableRecord, 'deleteById').mockResolvedValue(undefined);

    await service.delete(CABLE_ID);

    expect(logger.log).toHaveBeenCalledWith(expect.stringMatching(/Cable cable-1 deleted .*actor=ops@example\.com/));
  });

  it('does not log when the mutation rejects', async () => {
    vi.spyOn(CableRecord, 'deleteById').mockRejectedValue(new Error('Cable not found'));

    await expect(service.delete(CABLE_ID)).rejects.toThrow('Cable not found');
    expect(logger.log).not.toHaveBeenCalled();
  });

  it('traces from the port type its URL slug names, scoped to the caller', async () => {
    const trace = vi.spyOn(CableRecord, 'trace').mockResolvedValue({} as never);

    await service.trace('front-port', 'fp-1');

    expect(trace).toHaveBeenCalledWith({ type: 'FRONT_PORT', id: 'fp-1' }, 'org-1');
  });
});
