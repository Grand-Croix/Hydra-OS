import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BridgeAgentTokenAuditEventType, createPrismaClient, type PrismaClient } from '../index.js';
import { PG_UNIQUE_VIOLATION, extractPgErrorCode } from './test-utils.js';

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)('BridgeAgentToken one-active-per-bridge partial unique index', () => {
  let prisma: PrismaClient;
  const createdDeviceIds: string[] = [];

  let bridgeAId: string;
  let bridgeBId: string;

  beforeAll(async () => {
    prisma = createPrismaClient({ connectionString: connectionString! });
    const a = await prisma.device.create({ data: { name: 'bridge-token-test-a' } });
    const b = await prisma.device.create({ data: { name: 'bridge-token-test-b' } });
    bridgeAId = a.id;
    bridgeBId = b.id;
    createdDeviceIds.push(bridgeAId, bridgeBId);
  });

  afterAll(async () => {
    await prisma.bridgeAgentTokenAuditEvent.deleteMany({ where: { bridgeId: { in: createdDeviceIds } } });
    // Tokens need no cleanup of their own: deleting the devices cascades them away
    // (proven by the bridge hard-deletion test below).
    await prisma.device.deleteMany({ where: { id: { in: createdDeviceIds } } });
    await prisma.$disconnect();
  });

  const makeToken = (bridgeId: string, status: 'ACTIVE' | 'REVOKED' = 'ACTIVE') =>
    prisma.bridgeAgentToken.create({
      data: {
        bridgeId,
        tokenHash: `hash-${Math.random()}`,
        displayId: `disp-${Math.random()}`,
        status,
        bootstrapExpiresAt: new Date(Date.now() + 3_600_000),
      },
    });

  it('allows ACTIVE + REVOKED tokens for the same bridge', async () => {
    await makeToken(bridgeAId, 'ACTIVE');
    await expect(makeToken(bridgeAId, 'REVOKED')).resolves.toBeDefined();
  });

  it('rejects a second ACTIVE token for the same bridge (unique violation)', async () => {
    await makeToken(bridgeBId, 'ACTIVE');
    const error = await makeToken(bridgeBId, 'ACTIVE')
      .then(() => null)
      .catch((e: unknown) => e);
    expect(error, 'expected unique violation for second ACTIVE token').not.toBeNull();
    const code = extractPgErrorCode(error);
    expect(code, `unexpected error shape: ${JSON.stringify(error)}`).toMatch(
      new RegExp(`^(${PG_UNIQUE_VIOLATION}|P2002)$`),
    );
  });

  it('permits the rotation flow: flip ACTIVE to REVOKED, then insert a new ACTIVE row', async () => {
    const bridge = await prisma.device.create({ data: { name: 'bridge-token-test-rotate' } });
    createdDeviceIds.push(bridge.id);

    const first = await makeToken(bridge.id, 'ACTIVE');
    await prisma.bridgeAgentToken.update({
      where: { id: first.id },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });
    const second = await makeToken(bridge.id, 'ACTIVE');

    const rows = await prisma.bridgeAgentToken.findMany({ where: { bridgeId: bridge.id } });
    expect(rows, 'revoked and re-minted rows must coexist').toHaveLength(2);
    expect(rows.find((r) => r.id === first.id)?.status).toBe('REVOKED');
    expect(rows.find((r) => r.id === second.id)?.status).toBe('ACTIVE');

    // The index still guards the invariant after a rotation: one more ACTIVE must fail.
    const error = await makeToken(bridge.id, 'ACTIVE')
      .then(() => null)
      .catch((e: unknown) => e);
    expect(error, 'expected unique violation for a second ACTIVE token after rotation').not.toBeNull();
    expect(extractPgErrorCode(error)).toMatch(new RegExp(`^(${PG_UNIQUE_VIOLATION}|P2002)$`));
  });

  it('allows simultaneous ACTIVE tokens for different bridges', async () => {
    const extra = await prisma.device.create({ data: { name: 'bridge-token-test-c' } });
    createdDeviceIds.push(extra.id);
    await expect(makeToken(extra.id, 'ACTIVE')).resolves.toBeDefined();
  });

  it('has no FK from BridgeAgentTokenAuditEvent to BridgeAgentToken (decoupled by migration 000300)', async () => {
    const rows = await prisma.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM pg_constraint
      WHERE conrelid = '"BridgeAgentTokenAuditEvent"'::regclass
        AND contype = 'f'
        AND confrelid = '"BridgeAgentToken"'::regclass
    `;
    expect(rows[0]?.n, 'audit table must not regain an FK to the token table').toBe(0);
  });

  it('audit events survive token hard-deletion', async () => {
    const token = await makeToken(bridgeAId, 'REVOKED');
    await prisma.bridgeAgentTokenAuditEvent.create({
      data: { tokenId: token.id, bridgeId: bridgeAId, event: BridgeAgentTokenAuditEventType.ISSUED },
    });

    await prisma.bridgeAgentToken.delete({ where: { id: token.id } });

    const audits = await prisma.bridgeAgentTokenAuditEvent.count({ where: { tokenId: token.id } });
    expect(audits, 'audit event must survive token deletion').toBe(1);
  });

  it('audit events survive bridge hard-deletion (tokens cascade away)', async () => {
    const bridge = await prisma.device.create({ data: { name: 'bridge-token-test-survive' } });
    createdDeviceIds.push(bridge.id);
    const token = await makeToken(bridge.id, 'ACTIVE');
    await prisma.bridgeAgentTokenAuditEvent.create({
      data: { tokenId: token.id, bridgeId: bridge.id, event: BridgeAgentTokenAuditEventType.ISSUED },
    });

    await prisma.device.delete({ where: { id: bridge.id } });

    const tokens = await prisma.bridgeAgentToken.count({ where: { bridgeId: bridge.id } });
    expect(tokens, 'tokens must cascade with the bridge').toBe(0);
    const audits = await prisma.bridgeAgentTokenAuditEvent.count({ where: { bridgeId: bridge.id } });
    expect(audits, 'audit event must survive bridge deletion').toBe(1);
  });
});
