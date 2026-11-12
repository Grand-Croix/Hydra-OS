import { describe, expect, it } from 'vitest';
import {
  CircuitSchema,
  CircuitTypeSchema,
  CreateCircuitTerminationRequestSchema,
  ProviderSchema,
  UpdateCircuitTerminationRequestSchema,
} from '../circuits';
import { DcimRackRoleListResponseSchema } from '../rack-roles';

const CIRCUIT_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const PROVIDER_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const TYPE_ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

const baseCircuit = {
  tags: [],
  id: CIRCUIT_ID,
  cid: 'CKT-001',
  status: 'ACTIVE',
  installDate: null,
  terminationDate: null,
  commitRate: 100_000_000,
  description: null,
  comments: null,
  providerId: PROVIDER_ID,
  circuitTypeId: TYPE_ID,
  organizationId: null,
  provider: { id: PROVIDER_ID, name: 'Ark Data Centers' },
  circuitType: { id: TYPE_ID, name: 'Transit', color: 'aa1409' },
  organization: null,
  bgpSessionCount: 1,
  terminations: [
    {
      id: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      termSide: 'A',
      portSpeed: 100_000_000,
      upstreamSpeed: null,
      xconnectId: null,
      description: null,
      circuitId: CIRCUIT_ID,
      zoneId: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      zone: {
        id: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
        name: 'AMS1',
        region: { id: 'ffffffff-ffff-ffff-ffff-ffffffffffff', name: 'Europe' },
      },
      providerNetworkId: null,
      providerNetwork: null,
      cable: null,
      connectedEndpoint: null,
      pathStatus: 'notCabled',
      occupied: false,
      createdAt: '2026-09-30T00:00:00.000Z',
      updatedAt: '2026-09-30T00:00:00.000Z',
    },
  ],
  createdAt: '2026-09-30T00:00:00.000Z',
  updatedAt: '2026-09-30T00:00:00.000Z',
};

const baseProvider = {
  id: PROVIDER_ID,
  name: 'Ark Data Centers',
  slug: 'ark',
  description: null,
  comments: null,
  circuitCount: 48,
  networkCount: 1,
  createdAt: '2026-09-30T00:00:00.000Z',
  updatedAt: '2026-09-30T00:00:00.000Z',
};

describe('CircuitSchema', () => {
  it('nests provider, circuit type, organization and terminations beside the ids', () => {
    expect(CircuitSchema.safeParse(baseCircuit).success).toBe(true);
  });

  it('rejects a circuit missing the provider summary', () => {
    const { provider: _provider, ...withoutProvider } = baseCircuit;
    expect(CircuitSchema.safeParse(withoutProvider).success).toBe(false);
  });

  it('rejects a provider summary that carries extra columns', () => {
    const leaky = { ...baseCircuit, provider: { ...baseCircuit.provider, slug: 'ark' } };
    expect(CircuitSchema.safeParse(leaky).success).toBe(false);
  });

  it('rejects a termination that ends in a zone and on a provider network at once', () => {
    const [termination] = baseCircuit.terminations;
    const both = {
      ...termination,
      providerNetworkId: 'ffffffff-ffff-ffff-ffff-ffffffffffff',
      providerNetwork: { id: 'ffffffff-ffff-ffff-ffff-ffffffffffff', name: 'Transit network' },
    };
    expect(CircuitSchema.safeParse({ ...baseCircuit, terminations: [both] }).success).toBe(false);
  });
});

describe('circuit termination requests', () => {
  const ZONE_ID = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  const NETWORK_ID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

  it('accepts a side that ends in a zone or on a provider network', () => {
    expect(CreateCircuitTerminationRequestSchema.safeParse({ termSide: 'A', zoneId: ZONE_ID }).success).toBe(true);
    expect(UpdateCircuitTerminationRequestSchema.safeParse({ providerNetworkId: NETWORK_ID }).success).toBe(true);
  });

  it('rejects a side that ends in a zone and on a provider network at once', () => {
    const both = { zoneId: ZONE_ID, providerNetworkId: NETWORK_ID };
    expect(CreateCircuitTerminationRequestSchema.safeParse({ termSide: 'Z', ...both }).success).toBe(false);
    expect(UpdateCircuitTerminationRequestSchema.safeParse(both).success).toBe(false);
  });

  it('rejects a zero port speed', () => {
    expect(UpdateCircuitTerminationRequestSchema.safeParse({ portSpeed: 0 }).success).toBe(false);
  });
});

describe('ProviderSchema', () => {
  it('carries circuit and network counts', () => {
    expect(ProviderSchema.safeParse(baseProvider).success).toBe(true);
  });

  it('rejects a negative circuit count', () => {
    expect(ProviderSchema.safeParse({ ...baseProvider, circuitCount: -1 }).success).toBe(false);
  });
});

const baseCircuitType = {
  id: TYPE_ID,
  name: 'Transit',
  slug: 'transit',
  color: null,
  description: null,
  circuitCount: 44,
  createdAt: '2026-09-30T00:00:00.000Z',
  updatedAt: '2026-09-30T00:00:00.000Z',
};

describe('CircuitTypeSchema', () => {
  it('carries the circuit count', () => {
    expect(CircuitTypeSchema.safeParse(baseCircuitType).success).toBe(true);
    expect(CircuitTypeSchema.safeParse({ ...baseCircuitType, circuitCount: undefined }).success).toBe(false);
  });
});

describe('DcimRackRoleListResponseSchema', () => {
  it('is a paginated envelope', () => {
    const result = DcimRackRoleListResponseSchema.safeParse({
      data: [],
      meta: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0 },
    });
    expect(result.success).toBe(true);
  });
});
