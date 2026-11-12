import { BillingFrequency, DeviceRole, InterfaceType, RackFace, ServerPowerStatus } from '@repo/database';
import type { DeviceCoreExtras, DeviceCoreRow } from '@repo/device-domain';
import { type CustomizationCatalog } from '@repo/layers';
import { DeviceAggregate } from 'src/common/device.types';
import { describe, expect, it } from 'vitest';
import { BaremetalPresenter } from '../baremetal.presenter';

type ServerRow = DeviceAggregate & DeviceCoreRow;

const NO_EXTRAS: DeviceCoreExtras = { tags: [], cables: 0 };

function createMinimalAggregate(overrides: Partial<ServerRow> = {}, deployments: unknown[] = []): ServerRow {
  return {
    id: 'device-1',
    name: 'test-device',
    nickname: null,
    serial: 'SN-001',
    systemSerial: null,
    assetTag: null,
    description: null,
    deviceModel: null,
    rackAssignment: null,
    primaryIp4: null,
    primaryIp6: null,
    oobIp: null,
    _count: {
      interfaces: 0,
      consolePorts: 0,
      consoleServerPorts: 0,
      powerPorts: 0,
      powerOutlets: 0,
      frontPorts: 0,
      rearPorts: 0,
    },
    status: 'ACTIVE' as any,
    role: DeviceRole.Server,
    networkType: 'Public' as any,
    zoneId: null,
    supplierId: 'supplier-1',
    skuId: null,
    deviceModelId: null,
    lastJobId: null,
    ipmiBootDeviceOverride: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    architecture: null,
    cpus: [],
    gpus: [],
    memoryConfig: null,
    storageDrives: [],
    zone: null,
    interfaces: [],
    supplier: {
      id: 'supplier-1',
      name: 'Test Supplier',
      tenantId: 'tenant-1',
      tenantType: 'SupplyCustomer' as any,
      logo: null,
      metadata: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      auth0OrganizationId: null,
      email: null,
      country: null,
      deletedAt: null,
    } as any,
    server: {
      id: 'server-1',
      deviceId: 'device-1',
      lifecycleStatus: 'INVENTORY' as any,
      powerStatus: ServerPowerStatus.Off,
      ipxeBuildTarget: null,
      ipxeBuildVersion: null,
      purgeTtys: null,
      storageLayouts: null,
      netplanOverride: null,
      vpcCapable: false,
      teeEnabled: false,
      ecoMode: false,
      hourlyPrice: null,
      floorHourlyPrice: null,
      isInterruptible: false,
      isListed: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      deployments,
      serversInReservationInvite: [],
    } as any,
    ...overrides,
  } as ServerRow;
}

describe('BaremetalPresenter', () => {
  describe('toResponse', () => {
    it('spreads the shared device core and keeps the value/label status', () => {
      const aggregate = createMinimalAggregate({
        systemSerial: 'SYS-9',
        assetTag: 'AT-1',
        zone: { id: 'zone-1', name: 'Andromeda', region: { id: 'region-1', name: 'EU' } },
        deviceModel: { id: 'model-1', manufacturer: { id: 'mfr-1', name: 'Supermicro' }, model: 'SYS-821', heightU: 8 },
        rackAssignment: { position: 36, face: RackFace.FRONT, heightU: 8, rack: { id: 'rack-1', name: 'R01' } },
      });
      const tags = [{ id: '7d3c0c52-4a52-4c36-9a51-7d1f5b3e2a10', name: 'gpu', slug: 'gpu', color: '00ff00' }];

      const result = BaremetalPresenter.toResponse(aggregate, { tags, cables: 3 });

      expect(result).toMatchObject({
        status: { value: 'inventory', label: 'Inventory' },
        serial: 'SYS-9',
        assetTag: 'AT-1',
        zone: { id: 'zone-1', name: 'Andromeda', region: { id: 'region-1', name: 'EU' } },
        deviceModel: { id: 'model-1', model: 'SYS-821', manufacturer: { id: 'mfr-1', name: 'Supermicro' } },
        rackAssignment: { rack: { id: 'rack-1', name: 'R01' }, position: 36, face: RackFace.FRONT, heightU: 8 },
        supplier: { id: 'supplier-1', name: 'Test Supplier' },
        tags,
        counts: { cables: 3, interfaces: 0 },
      });
    });

    it('passes base layers through from catalog without transformation', () => {
      const aggregate = createMinimalAggregate();
      const catalog: CustomizationCatalog = {
        bases: [
          { id: 'l-1', slug: 'ubuntu-noble', name: 'Ubuntu Noble', family: 'base' },
          { id: 'l-2', slug: 'debian-bookworm', name: 'Debian Bookworm', family: 'base' },
        ],
        componentsByBase: {},
      };

      const result = BaremetalPresenter.toResponse(aggregate, NO_EXTRAS, catalog);

      expect(result.availableBaseLayers).toEqual([
        { id: 'l-1', slug: 'ubuntu-noble', name: 'Ubuntu Noble', family: 'base' },
        { id: 'l-2', slug: 'debian-bookworm', name: 'Debian Bookworm', family: 'base' },
      ]);
    });

    it('exposes the active deployment id for the deployment page', () => {
      const aggregate = createMinimalAggregate({}, [
        {
          id: 'dep-1',
          nickname: null,
          startDate: new Date('2026-09-16T10:00:00.000Z'),
          endDate: null,
          deployer: null,
          reservation: null,
        },
      ]);

      const result = BaremetalPresenter.toResponse(aggregate, NO_EXTRAS);

      expect(result.deployment?.id).toBe('dep-1');
    });

    it('carries the open diagnostic log state onto list rows so the server list can flag them', () => {
      const result = BaremetalPresenter.toResponse(createMinimalAggregate(), NO_EXTRAS, undefined, {
        level: 'fail',
        reviewed: false,
      });

      expect(result.diagnosticLogs).toEqual({ level: 'fail', reviewed: false });
    });

    it('omits diagnosticLogs from single-server responses that did not compute it', () => {
      const result = BaremetalPresenter.toResponse(createMinimalAggregate(), NO_EXTRAS);

      expect(result).not.toHaveProperty('diagnosticLogs');
    });

    it('returns empty availableBaseLayers when no catalog is provided', () => {
      const aggregate = createMinimalAggregate();

      const result = BaremetalPresenter.toResponse(aggregate, NO_EXTRAS);

      expect(result.availableBaseLayers).toEqual([]);
    });

    it('returns empty availableBaseLayers when catalog has empty bases', () => {
      const aggregate = createMinimalAggregate();
      const catalog: CustomizationCatalog = { bases: [], componentsByBase: {} };

      const result = BaremetalPresenter.toResponse(aggregate, NO_EXTRAS, catalog);

      expect(result.availableBaseLayers).toEqual([]);
    });

    it('maps interfaces with null macAddress to empty string and includes ip_addresses', () => {
      const aggregate = createMinimalAggregate({
        interfaces: [
          {
            id: 'iface-1',
            name: 'eth0',
            type: InterfaceType.ETHERNET_10G,
            enabled: true,
            mtu: null,
            macAddress: null,
            speed: null,
            mgmtOnly: false,
            markConnected: true,
            mode: null,
            description: null,
            linkType: null,
            guid: null,
            portState: null,
            maxSpeedGbps: null,
            pciDeviceId: null,
            lldpNeighborName: null,
            lldpNeighborPort: null,
            lldpNeighborDescr: null,
            lldpNeighborMgmtIp: null,
            driver: null,
            operstate: null,
            linkOperUp: null,
            linkPhysicalUp: null,
            deviceId: 'device-1',
            lagId: null,
            parentId: null,
            deletedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            ipAddresses: [
              {
                id: 'ip-1',
                address: '10.0.0.5',
                status: 'ACTIVE' as any,
                dnsName: null,
                createdAt: new Date(),
                updatedAt: new Date(),
                deletedAt: null,
                organizationId: 'supplier-1',
                vrfId: null,
                assignedObjectType: null,
                assignedObjectId: null,
                interfaceId: 'iface-1',
                natInsideId: null,
                routingPrefixId: null,
              },
            ],
          },
        ],
      });

      const result = BaremetalPresenter.toResponse(aggregate, NO_EXTRAS);

      expect(result.interfaces).toEqual([
        {
          name: 'eth0',
          type: InterfaceType.ETHERNET_10G,
          mac_address: '',
          ip_addresses: [{ id: 'ip-1', address: '10.0.0.5' }],
          mark_connected: true,
          enabled: true,
          mgmt_only: false,
        },
      ]);
    });

    it('pairs the public and private IPv4 for a NAT-networked device', () => {
      const aggregate = createMinimalAggregate({
        networkType: 'NAT' as any,
        interfaces: [
          {
            id: 'iface-nat',
            name: 'eth0',
            type: null,
            enabled: true,
            mtu: null,
            macAddress: '00:11:22:33:44:55',
            speed: null,
            mgmtOnly: false,
            mode: null,
            description: null,
            linkType: null,
            guid: null,
            portState: null,
            maxSpeedGbps: null,
            pciDeviceId: null,
            lldpNeighborName: null,
            lldpNeighborPort: null,
            lldpNeighborDescr: null,
            lldpNeighborMgmtIp: null,
            deviceId: 'device-1',
            lagId: null,
            parentId: null,
            deletedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            ipAddresses: [
              {
                id: 'ip-nat',
                address: '10.0.0.5/24',
                status: 'ACTIVE' as any,
                dnsName: null,
                createdAt: new Date(),
                updatedAt: new Date(),
                deletedAt: null,
                organizationId: 'supplier-1',
                vrfId: null,
                assignedObjectType: null,
                assignedObjectId: null,
                interfaceId: 'iface-nat',
                natOutside: [{ address: '203.0.113.5/32' }],
              },
            ],
          },
        ] as any,
      });

      const result = BaremetalPresenter.toResponse(aggregate, NO_EXTRAS);

      expect(result.networking.ipv4).toBe('203.0.113.5');
      expect(result.networking.privateIpv4).toBe('10.0.0.5');
    });

    it('pairs privateIpv4 with the public address the primaryIp4 slot shows on a NAT device', () => {
      const aggregate = createMinimalAggregate({
        networkType: 'NAT' as any,
        primaryIp4: { id: 'ip-nat2', address: '203.0.113.6/32', deletedAt: null, vrf: null },
        interfaces: [
          {
            id: 'iface-nat',
            name: 'eth0',
            type: null,
            enabled: true,
            mtu: null,
            macAddress: '00:11:22:33:44:55',
            speed: null,
            mgmtOnly: false,
            mode: null,
            description: null,
            linkType: null,
            guid: null,
            portState: null,
            maxSpeedGbps: null,
            pciDeviceId: null,
            lldpNeighborName: null,
            lldpNeighborMgmtIp: null,
            deviceId: 'device-1',
            lagId: null,
            parentId: null,
            deletedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            ipAddresses: [
              {
                id: 'ip-nat',
                address: '10.0.0.5/24',
                status: 'ACTIVE' as any,
                dnsName: null,
                createdAt: new Date(),
                updatedAt: new Date(),
                deletedAt: null,
                organizationId: 'supplier-1',
                vrfId: null,
                assignedObjectType: null,
                assignedObjectId: null,
                interfaceId: 'iface-nat',
                natOutside: [{ address: '203.0.113.5/32' }],
              },
              {
                id: 'ip-nat2',
                address: '10.0.0.6/24',
                status: 'ACTIVE' as any,
                dnsName: null,
                createdAt: new Date(),
                updatedAt: new Date(),
                deletedAt: null,
                organizationId: 'supplier-1',
                vrfId: null,
                assignedObjectType: null,
                assignedObjectId: null,
                interfaceId: 'iface-nat',
                natOutside: [{ address: '203.0.113.6/32' }],
              },
            ],
          },
        ] as any,
      });

      const result = BaremetalPresenter.toResponse(aggregate, NO_EXTRAS);

      expect(result.networking.ipv4).toBe('203.0.113.6');
      expect(result.networking.privateIpv4).toBe('10.0.0.6');
    });

    it('keeps privateIpv4 null for a directly-routed (Public) device', () => {
      const result = BaremetalPresenter.toResponse(createMinimalAggregate(), NO_EXTRAS);

      expect(result.networking.privateIpv4).toBeNull();
    });

    it('includes deployerEmail when the reservation invite belongs to the supplier', () => {
      const result = BaremetalPresenter.toResponse(createDeployedAggregate('supplier-1'), NO_EXTRAS);
      expect(result.deployment?.deployerEmail).toBe('buyer@example.com');
    });

    it('redacts deployerEmail when the reservation has no invite', () => {
      const result = BaremetalPresenter.toResponse(createDeployedAggregate(null), NO_EXTRAS);
      expect(result.deployment?.deployerEmail).toBeNull();
    });

    it('redacts deployerEmail when the invite belongs to another org', () => {
      const result = BaremetalPresenter.toResponse(createDeployedAggregate('hydra-org'), NO_EXTRAS);
      expect(result.deployment?.deployerEmail).toBeNull();
    });
  });
});

function createDeployedAggregate(inviteOrganizationId: string | null): ServerRow {
  const reservationInvite =
    inviteOrganizationId === null
      ? null
      : {
          id: 'invite-1',
          inviteeEmail: 'buyer@example.com',
          inviterEmail: 'sales@supplier.com',
          inviteeOrganizationId: null,
          price: 100,
          billingFrequency: BillingFrequency.WEEKLY,
          manualBilling: false,
          interruptibleNoticePeriod: null,
          notes: null,
          dateAccepted: new Date('2026-01-02'),
          dateCreated: new Date('2026-01-01'),
          dateDeleted: null,
          dateExpires: new Date('2027-01-01'),
          dateUpdated: null,
          organizationId: inviteOrganizationId,
          reservationId: 'res-1',
        };

  return createMinimalAggregate({}, [
    {
      id: 'dep-1',
      nickname: '',
      startDate: new Date('2026-01-01'),
      endDate: null,
      deployer: { email: 'buyer@example.com' },
      reservation: {
        id: 'res-1',
        price: 100,
        billingFrequency: BillingFrequency.WEEKLY,
        reservationInvite,
      },
    },
  ]);
}
