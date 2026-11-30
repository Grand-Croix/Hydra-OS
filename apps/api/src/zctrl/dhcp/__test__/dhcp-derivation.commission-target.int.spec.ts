import { Test } from '@nestjs/testing';
import { createPrismaClientOptions, DeviceRole, JobStatus, JobType } from '@repo/database';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createFreshDatabase, type FreshDatabase } from '../../../__test__/fresh-database';
import { DhcpDerivationService } from '../dhcp-derivation.service';

// Proves the reservation's iPXE target falls back to the open Commission job keyed Job.id == Device.id,
// and that a Server row wins over the job, on migrated Postgres.
describe('DhcpDerivationService commission-job iPXE target (real migrated Postgres)', () => {
  let database: FreshDatabase | undefined;
  let prisma: PrismaClient;
  let service: DhcpDerivationService;
  let orgId: string;
  let zoneId: string;
  let prefixId: string;
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), verbose: vi.fn() };

  const seedDevice = async (
    host: number,
    opts: { serverTarget?: 'SNPONLY'; job?: { type: JobType; status: JobStatus } },
  ) => {
    const mac = `aa:bb:cc:dd:ee:${host.toString(16).padStart(2, '0')}`;
    const device = await prisma.device.create({
      data: { name: `dhcp-${host}`, supplierId: orgId, zoneId, role: DeviceRole.Server },
    });
    const iface = await prisma.interface.create({ data: { name: 'eth0', deviceId: device.id, macAddress: mac } });
    await prisma.ipAddress.create({
      data: { address: `10.77.0.${host}/24`, organizationId: orgId, interfaceId: iface.id },
    });
    if (opts.serverTarget) {
      await prisma.server.create({ data: { deviceId: device.id, ipxeBuildTarget: opts.serverTarget } });
    }
    if (opts.job) {
      await prisma.job.create({
        data: { id: device.id, jobType: opts.job.type, status: opts.job.status, job: { ipxeBuildTarget: 'SNP' } },
      });
    }
    return mac;
  };

  const targetFor = async (mac: string) => {
    const reservations = await service.listReservationsForPrefix(prefixId);
    return reservations.find((r) => r.mac === mac)?.ipxeBuildTarget;
  };

  beforeAll(async () => {
    database = await createFreshDatabase('hydraos_dhcp_commission_target');
    prisma = new PrismaClient(createPrismaClientOptions({ connectionString: database.url }));
    await prisma.$connect();
    const moduleRef = await Test.createTestingModule({
      providers: [
        DhcpDerivationService,
        { provide: PrismaClient, useValue: prisma },
        { provide: `LoggerService${DhcpDerivationService.name}`, useValue: logger },
      ],
    }).compile();
    service = moduleRef.get(DhcpDerivationService);

    orgId = (await prisma.organization.create({ data: { name: 'dhcp-org', tenantType: 'SupplyCustomer' } })).id;
    zoneId = (await prisma.zone.create({ data: { name: 'dhcp-zone', organizationId: orgId } })).id;
    const [row] = await prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO "Prefix" (id, prefix, "updatedAt", "organizationId", "zoneId")
      VALUES (gen_random_uuid()::text, '10.77.0.0/24'::cidr, now(), ${orgId}, ${zoneId})
      RETURNING id
    `;
    prefixId = row.id;
  }, 180_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.drop();
  }, 60_000);

  it.each([JobStatus.Pending, JobStatus.InProgress])(
    'takes the target from a %s commission job before the Server row exists',
    async (status) => {
      const mac = await seedDevice(status === JobStatus.Pending ? 10 : 11, {
        job: { type: JobType.Commission, status },
      });

      expect(await targetFor(mac)).toBe('SNP');
    },
  );

  it('keeps the Server target over the reopened job a retry leaves behind', async () => {
    const mac = await seedDevice(20, {
      serverTarget: 'SNPONLY',
      job: { type: JobType.Commission, status: JobStatus.Pending },
    });

    expect(await targetFor(mac)).toBe('SNPONLY');
  });

  it.each([JobStatus.Completed, JobStatus.Failed])('ignores a %s commission job', async (status) => {
    const mac = await seedDevice(status === JobStatus.Completed ? 30 : 31, {
      job: { type: JobType.Commission, status },
    });

    expect(await targetFor(mac)).toBeNull();
  });

  it('ignores an open job of another type that shares the device id', async () => {
    const mac = await seedDevice(40, { job: { type: JobType.Provision, status: JobStatus.Pending } });

    expect(await targetFor(mac)).toBeNull();
  });
});
