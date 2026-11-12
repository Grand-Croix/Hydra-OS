import { ConflictException, Inject, Injectable, NotFoundException, forwardRef } from '@nestjs/common';
import { ZONE_SNMP_DEFAULT_PURPOSES } from '@repo/api-client';
import {
  DeviceRole,
  DeviceSecretActorType,
  DeviceSecretAuditEventType,
  DeviceSecretKind,
  Prisma,
  ZoneSecretPurpose,
} from '@repo/database';
import { Redis } from 'ioredis';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { BridgeQueueService } from 'src/brokkr-bridge/queue/bridge-queue.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { REDIS_CLIENT } from 'src/common/redis';
import type { DelegatedSecretActor } from 'src/device-secret/device-secret-access.service';
import { DeviceSecretAuditService, type DeviceSecretActor } from 'src/device-secret/device-secret-audit.service';
import { sealDeviceSecret } from 'src/device-secret/device-secret.crypto';
import type { SealedSecretEnvelope } from 'src/device-secret/device-secret.service';
import { resolveUserEmails } from 'src/device-secret/resolve-user-emails';
import { consumeRevealStash } from 'src/device-secret/reveal-stash.crypto';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { ZoneCryptoConfig } from 'src/zone-crypto/zone-crypto.config';
import { ZoneCryptoRepository } from 'src/zone-crypto/zone-crypto.repository';
import { zoneSecretAadDeviceId } from './zone-secret-aad';

type RevealStatus =
  | { status: 'pending'; secret: null }
  | { status: 'ready'; secret: Record<string, string> }
  | { status: 'unavailable'; secret: null };

export interface ZoneSecretVersion {
  version: number;
  purpose: ZoneSecretPurpose;
  kind: DeviceSecretKind;
  createdAt: string;
  createdBy: string;
  invalidatedAt: string | null;
}

const VERSION_META_SELECT = {
  version: true,
  purpose: true,
  kind: true,
  createdAt: true,
  createdById: true,
  invalidatedAt: true,
} satisfies Prisma.ZoneSecretSelect;

type VersionRow = Prisma.ZoneSecretGetPayload<{ select: typeof VERSION_META_SELECT }>;

export const ZONE_SNMP_PURPOSES: Partial<Record<DeviceRole, ZoneSecretPurpose>> = ZONE_SNMP_DEFAULT_PURPOSES;

export type SealedZoneSecretEnvelope = Omit<SealedSecretEnvelope, 'purpose'> & { purpose: ZoneSecretPurpose };

// Callers gate access (the plugin seam admits only the operator org). Only the SNMP defaults reach a bridge, under the device atoms of devices without their own.
@Injectable()
export class ZoneSecretService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly zoneCryptoConfig: ZoneCryptoConfig,
    private readonly zoneCryptoRepository: ZoneCryptoRepository,
    private readonly audit: DeviceSecretAuditService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(forwardRef(() => BridgeQueueService)) private readonly bridgeQueue: BridgeQueueService,
    @Logger(ZoneSecretService.name) private readonly logger: LoggerService,
  ) {}

  /** `ifAbsent` returns the newest live current-generation version of the purpose (any kind) instead of writing. */
  async writeFor(
    actor: DelegatedSecretActor,
    zoneId: string,
    input: { purpose: ZoneSecretPurpose; kind: DeviceSecretKind; secret: Record<string, string>; ifAbsent: boolean },
  ): Promise<{ created: boolean; version: ZoneSecretVersion }> {
    await this.assertZoneExists(zoneId);
    const hubPriv = this.zoneCryptoConfig.privateKey;
    if (hubPriv === null) {
      throw new ConflictException('Cannot store secret: hub crypto dormant (BROKKR_HUB_PRIVATE_KEY not set)');
    }
    if (!(await this.zoneCryptoRepository.findEnrollmentByZoneId(zoneId))) {
      throw this.notEnrolled(zoneId);
    }

    // Same lock, re-read, seal, version and audit order as DeviceSecretService.write; change the two together.
    // Serialised per (zone, purpose) so versions are contiguous and racing `ifAbsent` writes create one version.
    const { row, created } = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`zone_secret:${zoneId}:${input.purpose}`}))`;
      // FOR SHARE makes a concurrent re-key wait for this commit, so its invalidation sweep sees the new row.
      const [enrollment] = await tx.$queryRaw<{ id: string; zonePub: Uint8Array; generation: number }[]>`
        SELECT "id", "zonePub", "generation" FROM "ZoneEnrollment" WHERE "zoneId" = ${zoneId} FOR SHARE`;
      if (!enrollment) throw this.notEnrolled(zoneId);
      if (input.ifAbsent) {
        const live = await tx.zoneSecret.findFirst({
          where: { zoneId, purpose: input.purpose, invalidatedAt: null, keyGen: enrollment.generation },
          orderBy: { version: 'desc' },
          select: VERSION_META_SELECT,
        });
        if (live) return { row: live, created: false };
      }
      const sealed = sealDeviceSecret(
        hubPriv,
        Buffer.from(enrollment.zonePub),
        Buffer.from(JSON.stringify(input.secret), 'utf8'),
        {
          zoneId,
          zoneKeyId: enrollment.id,
          deviceId: zoneSecretAadDeviceId(zoneId),
          purpose: input.purpose,
          kind: input.kind,
          keyGen: enrollment.generation,
        },
      );
      const latest = await tx.zoneSecret.findFirst({
        where: { zoneId, purpose: input.purpose },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const version = (latest?.version ?? 0) + 1;
      const createdRow = await tx.zoneSecret.create({
        data: {
          zoneId,
          purpose: input.purpose,
          kind: input.kind,
          version,
          ephPub: sealed.ephPub,
          ciphertext: sealed.ciphertext,
          tag: sealed.tag,
          zoneKeyId: enrollment.id,
          keyGen: enrollment.generation,
          createdById: actor.userId,
        },
        select: VERSION_META_SELECT,
      });
      await this.audit.record(
        {
          zoneId,
          event: latest ? DeviceSecretAuditEventType.UPDATE : DeviceSecretAuditEventType.WRITE,
          zoneSecretPurpose: input.purpose,
          kind: input.kind,
          version,
          actor: { type: DeviceSecretActorType.USER, id: actor.userId },
          payload: { keyGen: enrollment.generation, ...(actor.apiKeyId ? { apiKeyId: actor.apiKeyId } : {}) },
        },
        tx,
      );
      return { row: createdRow, created: true };
    });

    this.logger.log(
      `Zone secret ${created ? 'WRITTEN' : 'REUSED'}: zone=${zoneId} ${row.purpose}/${row.kind} v${row.version} ` +
        `actor=${actor.email} (${actor.userId})${actor.apiKeyId ? ` apiKey=${actor.apiKeyId}` : ''}`,
    );
    const emails = created
      ? new Map([[actor.userId, actor.email]])
      : await resolveUserEmails(this.prisma, [row.createdById]);
    return { created, version: toVersion(row, emails) };
  }

  /** Marks stale-key versions invalidated first, so the list reflects a re-keyed zone immediately. */
  async listVersionsFor(zoneId: string): Promise<ZoneSecretVersion[]> {
    await this.assertZoneExists(zoneId);
    await this.invalidateStale(zoneId);
    const rows = await this.prisma.zoneSecret.findMany({
      where: { zoneId },
      orderBy: [{ purpose: 'asc' }, { version: 'desc' }],
      select: VERSION_META_SELECT,
    });
    const emails = await resolveUserEmails(
      this.prisma,
      rows.map((row) => row.createdById),
    );
    return rows.map((row) => toVersion(row, emails));
  }

  /** The zone's SNMP default for this device's role, if it is of `kind`; the device's own secret is the caller's to check first. */
  async getSnmpDefaultFor(
    deviceId: string,
    kind: DeviceSecretKind,
    actor: DeviceSecretActor,
  ): Promise<SealedZoneSecretEnvelope | null> {
    const device = await this.prisma.device.findUnique({
      where: { id: deviceId },
      select: { zoneId: true, role: true },
    });
    const purpose = device?.role ? ZONE_SNMP_PURPOSES[device.role] : undefined;
    if (!device?.zoneId || purpose === undefined) return null;
    await this.invalidateStale(device.zoneId);
    const row = await this.prisma.zoneSecret.findFirst({
      where: { zoneId: device.zoneId, purpose, invalidatedAt: null },
      orderBy: { version: 'desc' },
    });
    if (!row || row.kind !== kind) return null;
    await this.audit.record({
      zoneId: row.zoneId,
      event: DeviceSecretAuditEventType.DISPATCH,
      zoneSecretPurpose: purpose,
      kind: row.kind,
      version: row.version,
      actor,
      payload: { keyGen: row.keyGen, deviceId },
    });
    return {
      zoneId: row.zoneId,
      zoneKeyId: row.zoneKeyId,
      deviceId: zoneSecretAadDeviceId(row.zoneId),
      purpose,
      kind: row.kind,
      keyGen: row.keyGen,
      ephPub: Buffer.from(row.ephPub).toString('base64'),
      ciphertext: Buffer.from(row.ciphertext).toString('base64'),
      tag: Buffer.from(row.tag).toString('base64'),
    };
  }

  // Flips only rows still live and audits only what it flipped, so concurrent lists never double-audit a row.
  private async invalidateStale(zoneId: string): Promise<void> {
    const enrollment = await this.zoneCryptoRepository.findEnrollmentByZoneId(zoneId);
    const live = await this.prisma.zoneSecret.findMany({
      where: { zoneId, invalidatedAt: null },
      select: { id: true, purpose: true, kind: true, version: true, keyGen: true },
    });
    const stale = live.filter((row) => row.keyGen !== enrollment?.generation);
    if (stale.length === 0) return;
    const flipped = await this.prisma.$transaction(async (tx) => {
      const ids = (
        await tx.zoneSecret.updateManyAndReturn({
          where: { id: { in: stale.map((row) => row.id) }, invalidatedAt: null },
          data: { invalidatedAt: new Date() },
          select: { id: true },
        })
      ).map((row) => row.id);
      for (const row of stale.filter((candidate) => ids.includes(candidate.id))) {
        await this.audit.record(
          {
            zoneId,
            event: DeviceSecretAuditEventType.INVALIDATED,
            zoneSecretPurpose: row.purpose,
            kind: row.kind,
            version: row.version,
            actor: { type: DeviceSecretActorType.SYSTEM, id: null },
            payload: {
              cause: 'STALE_ZONE_KEY',
              sealedKeyGen: row.keyGen,
              currentKeyGen: enrollment?.generation ?? null,
            },
          },
          tx,
        );
      }
      return ids.length;
    });
    if (flipped > 0) {
      this.logger.warn(`Invalidated ${flipped} stale-key zone secret(s) for zone ${zoneId} (zone re-keyed)`);
    }
  }

  /** Queues the version to the zone bridge to open; poll getRevealStatusFor with the returned id. */
  async requestRevealFor(
    actor: DelegatedSecretActor,
    zoneId: string,
    purpose: ZoneSecretPurpose,
    version: number,
  ): Promise<{ requestId: string; status: 'pending' }> {
    // The stash needs the hub key, so a reveal could never complete while crypto is dormant.
    if (this.zoneCryptoConfig.privateKey === null) {
      throw new ConflictException('Hub crypto is dormant (BROKKR_HUB_PRIVATE_KEY not set); cannot reveal a secret');
    }
    await this.assertZoneExists(zoneId);
    const row = await this.prisma.zoneSecret.findUnique({
      where: { zoneId_purpose_version: { zoneId, purpose, version } },
    });
    if (!row) throw new NotFoundException(`No ${purpose} secret version ${version} for zone ${zoneId}`);
    const enrollment = await this.zoneCryptoRepository.findEnrollmentByZoneId(zoneId);
    if (!enrollment) throw this.notEnrolled(zoneId);
    if (row.invalidatedAt !== null || row.keyGen !== enrollment.generation) {
      await this.invalidateStale(zoneId);
      throw new ConflictException(
        `${purpose} secret version ${version} was sealed to a superseded zone key and cannot be revealed`,
      );
    }
    const aadDeviceId = zoneSecretAadDeviceId(zoneId);
    const envelope = {
      zoneId,
      zoneKeyId: row.zoneKeyId,
      deviceId: aadDeviceId,
      purpose,
      kind: row.kind,
      keyGen: row.keyGen,
      ephPub: Buffer.from(row.ephPub).toString('base64'),
      ciphertext: Buffer.from(row.ciphertext).toString('base64'),
      tag: Buffer.from(row.tag).toString('base64'),
    };
    const requestId = randomUUID();
    this.logger.log(
      `Zone secret REVEAL requested: zone=${zoneId} ${purpose} v${version} request=${requestId} ` +
        `actor=${actor.email} (${actor.userId})${actor.apiKeyId ? ` apiKey=${actor.apiKeyId}` : ''}`,
    );
    // Hard, not fail-soft: a reveal produces plaintext, so it must never proceed without a durable request record.
    await this.prisma.$transaction((tx) =>
      this.audit.record(
        {
          zoneId,
          event: DeviceSecretAuditEventType.REVEAL_REQUESTED,
          zoneSecretPurpose: purpose,
          kind: row.kind,
          version,
          requestId,
          actor: { type: DeviceSecretActorType.USER, id: actor.userId },
          payload: { keyGen: row.keyGen, ...(actor.apiKeyId ? { apiKeyId: actor.apiKeyId } : {}) },
        },
        tx,
      ),
    );
    await this.bridgeQueue.enqueueSagaJob(
      zoneId,
      'secret_reveal',
      requestId,
      { request_id: requestId, device_id: aadDeviceId, secret: envelope },
      aadDeviceId,
    );
    return { requestId, status: 'pending' };
  }

  async getRevealStatusFor(actor: DelegatedSecretActor, zoneId: string, requestId: string): Promise<RevealStatus> {
    const requested = await this.prisma.deviceSecretAuditEvent.findFirst({
      where: { zoneId, requestId, event: DeviceSecretAuditEventType.REVEAL_REQUESTED },
      select: { actor: true, zoneSecretPurpose: true, kind: true, version: true, createdAt: true },
    });
    // Every operator-org caller shares one plugin channel, so the request id alone must not unlock the plaintext.
    if (!requested?.zoneSecretPurpose || requested.actor !== actor.userId) {
      throw new NotFoundException('Reveal request not found');
    }
    const hubPriv = this.zoneCryptoConfig.privateKey;
    if (hubPriv === null) {
      this.logger.error(`Cannot open reveal stash for ${requestId}: hub crypto dormant`);
      return { status: 'unavailable', secret: null };
    }
    const stash = await consumeRevealStash(
      this.redis,
      hubPriv,
      zoneSecretAadDeviceId(zoneId),
      requestId,
      requested.createdAt,
    );
    if (stash.kind === 'pending') return { status: 'pending', secret: null };
    if (stash.kind === 'consumed') return { status: 'unavailable', secret: null };
    if (stash.kind === 'expired') {
      this.logger.warn(`Zone reveal ${zoneId}/${requestId} passed its deadline without a readable bridge reply`);
      return { status: 'unavailable', secret: null };
    }

    const delivered = (extra?: Prisma.InputJsonObject) =>
      this.audit.record({
        zoneId,
        event: DeviceSecretAuditEventType.REVEAL_DELIVERED,
        zoneSecretPurpose: requested.zoneSecretPurpose,
        kind: requested.kind,
        version: requested.version,
        requestId,
        actor: { type: DeviceSecretActorType.USER, id: actor.userId },
        ...(extra ? { payload: extra } : {}),
      });
    if (stash.kind === 'unreadable') {
      this.logger.error(`Unreadable reveal stash for zone ${zoneId}/${requestId}: ${getErrorMessage(stash.error)}`);
      await delivered({ stashUnreadable: true });
      return { status: 'unavailable', secret: null };
    }
    // DeviceSecretAuditService.record without a tx fails soft, so audit bookkeeping never drops the delivered secret.
    await delivered();
    return { status: 'ready', secret: stash.secret };
  }

  private async assertZoneExists(zoneId: string): Promise<void> {
    const zone = await this.prisma.zone.findUnique({ where: { id: zoneId }, select: { id: true, deletedAt: true } });
    if (!zone || zone.deletedAt) throw new NotFoundException('Zone not found');
  }

  private notEnrolled(zoneId: string): ConflictException {
    return new ConflictException(`Cannot store secret: zone ${zoneId} is not enrolled; cannot seal a secret to it`);
  }
}

function toVersion(row: VersionRow, emails: Map<string, string>): ZoneSecretVersion {
  return {
    version: row.version,
    purpose: row.purpose,
    kind: row.kind,
    createdAt: row.createdAt.toISOString(),
    createdBy: emails.get(row.createdById) ?? row.createdById,
    invalidatedAt: row.invalidatedAt ? row.invalidatedAt.toISOString() : null,
  };
}
