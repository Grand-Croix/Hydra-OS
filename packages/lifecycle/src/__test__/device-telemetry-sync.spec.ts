import { DeviceRole, ServerLifecycleStatus, ServerPowerStatus, ZoneNetworkType } from '@repo/database';
import { describe, expect, it, vi } from 'vitest';
import { DeviceTelemetrySync, type DeviceTelemetryPrisma, type DeviceTelemetryRedis } from '../device-telemetry-sync';

const ZONE = 'zone-1';

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pdu-1',
    zoneId: ZONE,
    deletedAt: null,
    role: DeviceRole.PDU,
    zone: null,
    server: null,
    internalName: 'PDU-A1',
    deviceModel: { slug: 'geist-rcxr', model: 'rCXR', manufacturer: { name: 'Vertiv' } },
    deviceSecrets: [],
    interfaces: [iface({ id: 'if-mgmt', name: 'mgmt0', mgmtOnly: true, ips: ['10.4.0.20/24'] })],
    ...overrides,
  };
}

function iface(opts: { id: string; name: string; mgmtOnly?: boolean; enabled?: boolean; ips: string[]; nat?: string }) {
  return {
    id: opts.id,
    name: opts.name,
    enabled: opts.enabled ?? true,
    mgmtOnly: opts.mgmtOnly ?? false,
    ipAddresses: opts.ips.map((address, i) => ({
      address,
      natOutside: i === 0 && opts.nat ? [{ address: opts.nat }] : [],
    })),
  };
}

function makeSync(
  opts: {
    rows?: unknown[];
    present?: string[];
    page?: unknown[];
    locked?: boolean;
    interfaces?: unknown[];
    ipAddresses?: unknown[];
    northSouth?: string[];
  } = {},
) {
  const findMany = vi.fn(async ({ select, cursor }: { select: Record<string, unknown>; cursor?: unknown }) => {
    if (cursor) return [];
    if (select.interfaces === undefined) return opts.page ?? [];
    return opts.rows ?? [];
  });
  const ops: Array<[string, string, string?, string?]> = [];
  const stored = new Map<string, string>((opts.present ?? []).map((key) => [key, 'stale']));
  const pipeline = () => {
    const queued: Array<() => [null, unknown]> = [];
    const p = {
      get: (key: string) => {
        queued.push(() => [null, stored.get(key) ?? null]);
        return p;
      },
      set: (key: string, value: string, nx?: 'NX') => {
        queued.push(() => (ops.push(['set', key, value, nx]), stored.set(key, value), [null, 'OK']));
        return p;
      },
      del: (key: string) => {
        queued.push(() => (ops.push(['del', key]), stored.delete(key), [null, 1]));
        return p;
      },
      exists: (key: string) => {
        queued.push(() => [null, stored.has(key) ? 1 : 0]);
        return p;
      },
      exec: async () => queued.map((run) => run()),
    };
    return p;
  };
  const redis = {
    pipeline,
    set: vi.fn(async () => (opts.locked ? null : 'OK')),
    get: vi.fn(async () => null),
    del: vi.fn(async () => 1),
  };
  const interfaceFindMany = vi.fn(async () => opts.interfaces ?? []);
  const ipAddressFindMany = vi.fn(async () => opts.ipAddresses ?? []);
  const tagAssignmentFindMany = vi.fn(async () => (opts.northSouth ?? []).map((objectId) => ({ objectId })));
  const logger = { log: vi.fn(), warn: vi.fn() };
  const onChanged = vi.fn(async () => undefined);
  const sync = new DeviceTelemetrySync(
    {
      device: { findMany },
      interface: { findMany: interfaceFindMany },
      ipAddress: { findMany: ipAddressFindMany },
      tagAssignment: { findMany: tagAssignmentFindMany },
    } as unknown as DeviceTelemetryPrisma,
    redis as unknown as DeviceTelemetryRedis,
    logger,
    onChanged,
  );
  return { sync, findMany, ops, logger, redis, interfaceFindMany, ipAddressFindMany, tagAssignmentFindMany, onChanged };
}

describe('DeviceTelemetrySync', () => {
  it('publishes the facts telegraf scrapes a pdu by: role, mgmt address and model', async () => {
    const { sync, ops } = makeSync({ rows: [row()] });

    sync.markDirty(['pdu-1']);
    await sync.flush();

    expect(ops).toHaveLength(1);
    const [op, key, value] = ops[0];
    expect([op, key]).toEqual(['set', `${ZONE}:device:pdu-1:telemetry`]);
    expect(JSON.parse(value ?? '')).toEqual({
      role: 'pdu',
      device_role: 'PDU',
      bmc_ip: '10.4.0.20',
      private_ip: null,
      public_ip: null,
      internal_name: 'PDU-A1',
      snmp_own_secret: false,
      snmp_default_purpose: 'SNMP_PDU',
      device_type: { slug: 'geist-rcxr', model: 'rCXR', manufacturer: { name: 'Vertiv' } },
    });
  });

  async function blobOf(device: ReturnType<typeof row>, northSouth: string[] = []) {
    const { sync, ops } = makeSync({ rows: [device], northSouth });
    sync.markDirty([device.id]);
    await sync.flush();
    return JSON.parse(ops[0][2] ?? '');
  }

  const server = (overrides: Record<string, unknown>) =>
    row({ id: 'srv-1', role: DeviceRole.Server, server: { powerStatus: ServerPowerStatus.On }, ...overrides });

  it('takes the bmc address from an interface named ipmi even when it is not flagged mgmt-only', async () => {
    const blob = await blobOf(
      server({ interfaces: [iface({ id: 'if-1', name: 'IPMI', ips: ['fe80::1/64', '10.4.0.31/24'] })] }),
    );

    expect(blob.bmc_ip).toBe('10.4.0.31');
    expect(blob.private_ip).toBeNull();
  });

  it('outside a vpc zone, pings the nat-mapped data address privately and its outside address publicly', async () => {
    const blob = await blobOf(
      server({
        interfaces: [
          iface({ id: 'if-bmc', name: 'ipmi', ips: ['10.4.0.31/24'] }),
          iface({ id: 'if-a', name: 'eno1', ips: ['10.8.0.5/24'] }),
          iface({ id: 'if-b', name: 'eno2', ips: ['10.9.0.5/24'], nat: '203.0.113.5/32' }),
        ],
      }),
    );

    expect(blob).toMatchObject({ bmc_ip: '10.4.0.31', private_ip: '10.9.0.5', public_ip: '203.0.113.5' });
  });

  it('publishes no public address when the data address has no nat mapping', async () => {
    const blob = await blobOf(server({ interfaces: [iface({ id: 'if-a', name: 'eno1', ips: ['198.51.100.7/24'] })] }));

    expect(blob).toMatchObject({ private_ip: '198.51.100.7', public_ip: null });
  });

  it('in a vpc zone, uses only enabled north-south interfaces for the data address', async () => {
    const blob = await blobOf(
      server({
        zone: { networkType: ZoneNetworkType.VPC },
        server: { powerStatus: ServerPowerStatus.On, lifecycleStatus: ServerLifecycleStatus.PROVISIONED },
        interfaces: [
          iface({ id: 'if-ib', name: 'eno1', ips: ['10.8.0.5/24'], nat: '203.0.113.1/32' }),
          iface({ id: 'if-off', name: 'eno2', enabled: false, ips: ['10.9.0.4/24'] }),
          iface({ id: 'if-ns', name: 'eno3', ips: ['10.9.0.5/24'], nat: '203.0.113.5/32' }),
        ],
      }),
      ['if-off', 'if-ns'],
    );

    expect(blob).toMatchObject({ private_ip: '10.9.0.5', public_ip: '203.0.113.5' });
  });

  it('hides the public address of a vpc server sitting in inventory', async () => {
    const blob = await blobOf(
      server({
        zone: { networkType: ZoneNetworkType.VPC },
        server: { powerStatus: ServerPowerStatus.On, lifecycleStatus: ServerLifecycleStatus.INVENTORY },
        interfaces: [iface({ id: 'if-ns', name: 'eno3', ips: ['10.9.0.5/24'], nat: '203.0.113.5/32' })],
      }),
      ['if-ns'],
    );

    expect(blob).toMatchObject({ private_ip: '10.9.0.5', public_ip: null });
  });

  it('tells the zone controller which SNMP secret to read: the zone default until the device has its own', async () => {
    const blobOf = async (overrides: Record<string, unknown>) => {
      const { sync, ops } = makeSync({ rows: [row(overrides)] });
      sync.markDirty(['pdu-1']);
      await sync.flush();
      return JSON.parse(ops[0]?.[2] ?? '{}');
    };

    expect(await blobOf({})).toMatchObject({ snmp_own_secret: false, snmp_default_purpose: 'SNMP_PDU' });
    expect(await blobOf({ deviceSecrets: [{ id: 's1' }] })).toMatchObject({ snmp_own_secret: true });
    expect(await blobOf({ role: DeviceRole.NetworkSwitch })).toMatchObject({ snmp_default_purpose: 'SNMP_SWITCH' });
  });

  it('carries no SNMP source for a role that is not polled over SNMP', async () => {
    const { sync, ops } = makeSync({ rows: [row({ role: DeviceRole.Server, server: null })] });
    sync.markDirty(['pdu-1']);
    await sync.flush();

    const blob = JSON.parse(ops[0]?.[2] ?? '{}');
    expect(blob).not.toHaveProperty('snmp_own_secret');
    expect(blob).not.toHaveProperty('snmp_default_purpose');
  });

  it('rebuilds a burst of changes to one device with one query and one write', async () => {
    const { sync, findMany, ops } = makeSync({ rows: [row()] });

    sync.markDirty(['pdu-1']);
    sync.markDirty(['pdu-1', null, undefined]);
    sync.markDirty(['pdu-1']);
    await sync.flush();

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(ops).toHaveLength(1);
  });

  it.each([
    ['a deleted device', { deletedAt: new Date() }],
    ['an unmonitored role', { role: DeviceRole.RackBrush }],
    ['a bridge, which does not monitor itself', { role: DeviceRole.Bridge }],
    ['a powered-off server', { role: DeviceRole.Server, server: { powerStatus: ServerPowerStatus.Off } }],
    // an offline server keeps powerStatus On in the db, so power alone would leave it probed and shown as suspended
    [
      'an offline server still recorded as powered on',
      {
        role: DeviceRole.Server,
        server: { powerStatus: ServerPowerStatus.On, lifecycleStatus: ServerLifecycleStatus.OFFLINE },
      },
    ],
  ])('withdraws the atom of %s so telegraf stops scraping it', async (_label, overrides) => {
    const { sync, ops } = makeSync({ rows: [row(overrides)], present: [`${ZONE}:device:pdu-1:telemetry`] });

    sync.markDirty(['pdu-1']);
    await sync.flush();

    expect(ops).toEqual([['del', `${ZONE}:device:pdu-1:telemetry`]]);
  });

  it('removes the atom left in the zone a device moved out of', async () => {
    const { sync, ops } = makeSync({ rows: [row({ zoneId: 'zone-2' })], present: [`${ZONE}:device:pdu-1:telemetry`] });

    sync.markDirty(['pdu-1'], { previousZoneId: ZONE });
    await sync.flush();

    expect(ops.map(([op, key]) => [op, key])).toEqual([
      ['del', `${ZONE}:device:pdu-1:telemetry`],
      ['set', 'zone-2:device:pdu-1:telemetry'],
    ]);
  });

  it("reads a model's devices before the delete nulls their deviceModelId, and marks them only after it", async () => {
    const { sync } = makeSync();
    const order: string[] = [];
    vi.spyOn(sync, 'devicesOfModel').mockImplementation(async () => (order.push('read'), ['device-1']));
    const markDirty = vi.spyOn(sync, 'markDirty').mockImplementation(() => void order.push('mark'));

    await sync.deleteModel('model-1', async () => void order.push('delete'));

    expect(order).toEqual(['read', 'delete', 'mark']);
    expect(markDirty).toHaveBeenCalledWith(['device-1']);
  });

  it('marks nothing when the model delete fails', async () => {
    const { sync } = makeSync();
    vi.spyOn(sync, 'devicesOfModel').mockResolvedValue(['device-1']);
    const markDirty = vi.spyOn(sync, 'markDirty');

    await expect(sync.deleteModel('model-1', () => Promise.reject(new Error('not found')))).rejects.toThrow(
      'not found',
    );
    expect(markDirty).not.toHaveBeenCalled();
  });

  it('keeps a committed model update a success when reading its devices fails', async () => {
    const { sync, logger } = makeSync();
    vi.spyOn(sync, 'devicesOfModel').mockRejectedValue(new Error('connection reset'));

    await expect(sync.markModelDirty('model-1')).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('connection reset'));
  });

  it('writes nothing on startup when every atom already exists, and loads no device rows', async () => {
    const { sync, findMany, ops } = makeSync({
      page: [{ id: 'pdu-1', zoneId: ZONE }],
      present: [`${ZONE}:device:pdu-1:telemetry`],
    });

    await sync.backfill();

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(ops).toEqual([]);
  });

  it('fills only missing atoms on startup and never overwrites one written meanwhile', async () => {
    const { sync, ops } = makeSync({
      page: [
        { id: 'pdu-1', zoneId: ZONE },
        { id: 'pdu-2', zoneId: ZONE },
      ],
      present: [`${ZONE}:device:pdu-1:telemetry`],
      rows: [row({ id: 'pdu-2' })],
    });

    await sync.backfill();

    expect(ops.map(([op, key, , nx]) => [op, key, nx])).toEqual([['set', `${ZONE}:device:pdu-2:telemetry`, 'NX']]);
  });

  it('reconcile overwrites a present atom from the row, so a change whose mark never ran still lands', async () => {
    const { sync, ops } = makeSync({
      page: [{ id: 'pdu-1' }],
      present: [`${ZONE}:device:pdu-1:telemetry`],
      rows: [row()],
    });

    await expect(sync.reconcile()).resolves.toBe(1);

    expect(ops.map(([op, key, , nx]) => [op, key, nx])).toEqual([['set', `${ZONE}:device:pdu-1:telemetry`, undefined]]);
  });

  it('writes nothing for a mark that leaves the atom as it was, so an unrelated edit does not churn the zone', async () => {
    const { sync, ops } = makeSync({ rows: [row()] });
    sync.markDirty(['pdu-1']);
    await sync.flush();

    sync.markDirty(['pdu-1']);
    await sync.flush();

    expect(ops).toHaveLength(1);
  });

  it('reports the devices whose atom changed, per zone, and stays silent when a mark changed nothing', async () => {
    const { sync, onChanged } = makeSync({
      rows: [row({ zoneId: 'zone-2' })],
      present: [`${ZONE}:device:pdu-1:telemetry`],
    });

    sync.markDirty(['pdu-1'], { previousZoneId: ZONE });
    await sync.flush();
    expect(onChanged.mock.calls).toEqual([
      [ZONE, ['pdu-1']],
      ['zone-2', ['pdu-1']],
    ]);

    onChanged.mockClear();
    sync.markDirty(['pdu-1']);
    await sync.flush();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('reconcile leaves a matching atom alone and counts only the ones it corrected', async () => {
    const { sync, ops } = makeSync({ page: [{ id: 'pdu-1' }], rows: [row()] });
    await expect(sync.reconcile()).resolves.toBe(1);

    await expect(sync.reconcile()).resolves.toBe(0);
    expect(ops).toHaveLength(1);
  });

  it('reconcile withdraws the atom of a device that is no longer monitored', async () => {
    const { sync, ops } = makeSync({
      page: [{ id: 'pdu-1' }],
      rows: [row({ role: DeviceRole.Bridge })],
      present: [`${ZONE}:device:pdu-1:telemetry`],
    });

    await sync.reconcile();

    expect(ops).toEqual([['del', `${ZONE}:device:pdu-1:telemetry`]]);
  });

  it('reconcile walks every page, carrying the cursor past a full one', async () => {
    const fullPage = Array.from({ length: 500 }, (_, i) => ({ id: `pdu-${String(i).padStart(3, '0')}` }));
    const { sync, findMany } = makeSync();
    findMany.mockImplementation(async ({ select, cursor }: { select: Record<string, unknown>; cursor?: unknown }) => {
      if (select.interfaces !== undefined) return [];
      return cursor ? [{ id: 'pdu-500' }] : fullPage;
    });

    await sync.reconcile();

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ cursor: { id: 'pdu-499' }, skip: 1 }));
  });

  it('reconcile waits its turn behind a flush in progress, so it cannot write an older row back over that flush', async () => {
    const order: string[] = [];
    let releaseFlush: () => void = () => undefined;
    const flushRead = new Promise<void>((resolve) => (releaseFlush = resolve));
    const { sync, findMany } = makeSync({ page: [{ id: 'pdu-1' }] });
    findMany.mockImplementation(async ({ select }: { select: Record<string, unknown> }) => {
      if (select.interfaces === undefined) return [{ id: 'pdu-1' }];
      const fromFlush = order.length === 0;
      order.push(fromFlush ? 'flush read' : 'reconcile read');
      if (fromFlush) await flushRead;
      return [row()];
    });

    sync.markDirty(['pdu-1']);
    const flushing = sync.onModuleDestroy();
    const reconciling = sync.reconcile();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(order).toEqual(['flush read']);

    releaseFlush();
    await Promise.all([flushing, reconciling]);
    expect(order).toEqual(['flush read', 'reconcile read']);
  });

  it('reconcile rejects when a chunk fails, so the caller counts it instead of reporting a clean pass', async () => {
    const { sync, findMany } = makeSync({ page: [{ id: 'pdu-1' }] });
    findMany.mockResolvedValueOnce([{ id: 'pdu-1' }]).mockRejectedValueOnce(new Error('connection reset'));

    await expect(sync.reconcile()).rejects.toThrow('connection reset');
  });

  it('leaves the startup backfill to whichever instance holds the lock', async () => {
    const { sync, findMany } = makeSync({ locked: true, page: [{ id: 'pdu-1', zoneId: ZONE }] });

    await sync.backfill();

    expect(findMany).not.toHaveBeenCalled();
  });

  // the only caller fires it at boot without awaiting, so a rejection would take the hub down
  it('never rejects from the startup backfill, even when the lock itself cannot be taken', async () => {
    const { sync, redis, logger } = makeSync();
    redis.set.mockRejectedValueOnce(new Error('redis down'));

    await expect(sync.backfill()).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('redis down'));
  });

  // nothing else rewrites a live atom, so a chunk lost to a transient failure must be retried
  it('queues a failed chunk again after a pause instead of dropping it', async () => {
    vi.useFakeTimers();
    try {
      const { sync, findMany, ops } = makeSync({ rows: [row()] });
      findMany.mockRejectedValueOnce(new Error('connection reset'));

      sync.markDirty(['pdu-1']);
      await sync.flush();
      expect(ops).toEqual([]);

      vi.advanceTimersByTime(30_000);
      await sync.flush();
      expect(ops.map(([op, key]) => [op, key])).toEqual([['set', `${ZONE}:device:pdu-1:telemetry`]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a committed address or interface write a success when resolving its devices fails', async () => {
    const { sync, logger, interfaceFindMany, ipAddressFindMany } = makeSync();
    interfaceFindMany.mockRejectedValueOnce(new Error('connection reset'));
    ipAddressFindMany.mockRejectedValueOnce(new Error('connection reset'));

    await expect(sync.markIpAddressesDirty(['ip-1'])).resolves.toBeUndefined();
    await expect(sync.markInterfacesDirty(['if-1'])).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });

  it('marks the device an edited address sits on and, for a nat outside address, the inside address device', async () => {
    const { sync } = makeSync({
      ipAddresses: [
        { interface: { deviceId: 'server-1' }, natInside: null },
        { interface: null, natInside: { interface: { deviceId: 'server-2' } } },
      ],
    });
    const markDirty = vi.spyOn(sync, 'markDirty');

    await sync.markIpAddressesDirty(['ip-1', 'ip-2']);

    expect(markDirty).toHaveBeenCalledWith(['server-1', undefined, undefined, 'server-2']);
  });

  it('marks the devices that own the edited interfaces', async () => {
    const { sync } = makeSync({ interfaces: [{ deviceId: 'server-1' }, { deviceId: 'server-2' }] });
    const markDirty = vi.spyOn(sync, 'markDirty');

    await sync.markInterfacesDirty(['if-1', 'if-2']);

    expect(markDirty).toHaveBeenCalledWith(['server-1', 'server-2']);
  });

  it('queries nothing when an edit carries no address or interface ids', async () => {
    const { sync, findMany, interfaceFindMany, ipAddressFindMany } = makeSync();

    await sync.markIpAddressesDirty([null, undefined]);
    await sync.markInterfacesDirty([]);

    expect([findMany, interfaceFindMany, ipAddressFindMany].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('writes marks still waiting on the flush delay when the module shuts down', async () => {
    vi.useFakeTimers();
    try {
      const { sync, ops } = makeSync({ rows: [row()] });

      sync.markDirty(['pdu-1']);
      await sync.onModuleDestroy();

      expect(ops.map(([op, key]) => [op, key])).toEqual([['set', `${ZONE}:device:pdu-1:telemetry`]]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('publishes a burst of marks with one write shortly after, without anyone calling flush', async () => {
    vi.useFakeTimers();
    try {
      const { sync, findMany, ops } = makeSync({ rows: [row()] });

      sync.markDirty(['pdu-1']);
      sync.markDirty(['pdu-1']);
      await vi.advanceTimersByTimeAsync(99);
      expect(findMany).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(findMany).toHaveBeenCalledTimes(1);
      expect(ops.map(([op, key]) => [op, key])).toEqual([['set', `${ZONE}:device:pdu-1:telemetry`]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('walks every page of devices on startup, resuming after the last id of a full page', async () => {
    const { sync, findMany, ops } = makeSync();
    const fullPage = Array.from({ length: 1000 }, (_, i) => ({ id: `pdu-${i}`, zoneId: ZONE }));
    findMany.mockImplementation(async ({ select, cursor }: { select: Record<string, unknown>; cursor?: unknown }) => {
      if (select.interfaces !== undefined) return [row({ id: 'pdu-1001' })];
      return cursor ? [{ id: 'pdu-1001', zoneId: ZONE }] : fullPage;
    });

    await sync.backfill();

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ cursor: { id: 'pdu-999' }, skip: 1 }));
    expect(ops.map(([op, key]) => [op, key])).toContainEqual(['set', `${ZONE}:device:pdu-1001:telemetry`]);
  });

  it('skips a startup write for a device demoted between the page read and its re-read', async () => {
    const { sync, ops, logger } = makeSync({
      page: [{ id: 'pdu-1', zoneId: ZONE }],
      rows: [row({ deletedAt: new Date() })],
    });

    await sync.backfill();

    expect(ops).toEqual([]);
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining(': 0 missing'));
  });

  it('marks every device of a renamed manufacturer, since the atom carries its name', async () => {
    const { sync, findMany } = makeSync({ page: [{ id: 'pdu-1' }, { id: 'pdu-2' }] });
    const markDirty = vi.spyOn(sync, 'markDirty');

    await sync.markManufacturerDirty('mfr-1');

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deviceModel: { manufacturerId: 'mfr-1' } } }),
    );
    expect(markDirty).toHaveBeenCalledWith(['pdu-1', 'pdu-2']);
  });
});
