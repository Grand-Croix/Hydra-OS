import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { DeviceSecretKind, DeviceSecretPurpose } from '@repo/database';
import { Logger } from 'src/common/decorators/logger.decorator';
import { ConfigAtomWriter, TTL_DEVICE_SECRET_SECONDS, deviceSecret, type AtomWriteResult } from 'src/common/redis';
import { LoggerService } from 'src/logger/logger.service';
import { ZoneSecretService } from 'src/zone-secret/zone-secret.service';
import { DeviceSecretAtomSchema, type DeviceSecretAtom } from './device-secret-atom.schema';
import { type DeviceSecretActor } from './device-secret-audit.service';
import { DeviceSecretService } from './device-secret.service';

export type DeviceSecretAtomWriteResult = { written: boolean; reason?: 'no-secret' | 'stale' };

@Injectable()
export class DeviceSecretAtomPublisher {
  constructor(
    private readonly deviceSecretService: DeviceSecretService,
    private readonly atomWriter: ConfigAtomWriter,
    @Inject(forwardRef(() => ZoneSecretService)) private readonly zoneSecretService: ZoneSecretService,
    @Logger(DeviceSecretAtomPublisher.name) private readonly logger: LoggerService,
  ) {}

  async publishCurrent(
    deviceId: string,
    purpose: DeviceSecretPurpose,
    kind: DeviceSecretKind,
    actor: DeviceSecretActor,
    opts: { requestId?: string | null } = {},
  ): Promise<DeviceSecretAtomWriteResult> {
    // a device's own SNMP secret of either kind wins; only a device with none falls back to the zone default
    const sealed =
      (await this.deviceSecretService.getCurrentSealedByKind(deviceId, purpose, kind, actor)) ??
      (purpose === DeviceSecretPurpose.SNMP && !(await this.deviceSecretService.hasLiveSecret(deviceId, purpose))
        ? await this.zoneSecretService.getSnmpDefaultFor(deviceId, kind, actor)
        : null);
    if (sealed === null) {
      this.logger.log(
        `Skipping sealed-secret atom publish for device ${deviceId} ${purpose}/${kind}: ` +
          `no live, openable secret (none written or invalidated by a zone re-key)`,
      );
      return { written: false, reason: 'no-secret' };
    }

    const value: DeviceSecretAtom = DeviceSecretAtomSchema.parse({
      zoneId: sealed.zoneId,
      zoneKeyId: sealed.zoneKeyId,
      deviceId: sealed.deviceId,
      purpose: sealed.purpose,
      kind: sealed.kind,
      keyGen: sealed.keyGen,
      ephPub: sealed.ephPub,
      ciphertext: sealed.ciphertext,
      tag: sealed.tag,
    });

    const key = deviceSecret(deviceId, purpose, kind);
    const result: AtomWriteResult = await this.atomWriter.writeAtomJson(
      sealed.zoneId,
      key,
      value,
      DeviceSecretAtomSchema,
      TTL_DEVICE_SECRET_SECONDS,
      { request_id: opts.requestId ?? null },
    );
    if (!result.written) {
      this.logger.warn(
        `Skipped sealed-secret atom write (${result.reason ?? 'not-written'}) for device ${deviceId} ` +
          `${purpose}/${kind} (key=${key}) — a newer atom won`,
      );
      return { written: false, reason: result.reason };
    }
    // the bridge prefers v3 over v2c, so the superseded kind's atom must go or a downgrade to v2c never lands
    if (purpose === DeviceSecretPurpose.SNMP) {
      const other = kind === DeviceSecretKind.SNMP_V3 ? DeviceSecretKind.SNMP_V2C : DeviceSecretKind.SNMP_V3;
      await this.atomWriter.delKey(sealed.zoneId, deviceSecret(deviceId, purpose, other));
    }
    this.logger.log(
      `Published sealed-secret atom for device ${deviceId} ${purpose}/${kind} ` +
        `(key=${key}, zone=${sealed.zoneId}, keyGen=${sealed.keyGen})`,
    );
    return { written: true };
  }
}
