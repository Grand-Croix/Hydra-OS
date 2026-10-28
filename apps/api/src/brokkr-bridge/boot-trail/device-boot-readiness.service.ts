import { Inject, Injectable } from '@nestjs/common';
import type { DeviceBootReadiness } from '@repo/api-client';
import { deviceBootReadiness, type GatewayDryRun, ServerSpecHelper, zoneServesDhcp } from '@repo/device-domain';
import type Redis from 'ioredis';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { REDIS_CLIENT } from 'src/common/redis';
import { readZoneDhcpHealth } from 'src/dcim-bridges/zone-dhcp-health.reader';
import { BaremetalRecord } from 'src/devices/baremetal.record';
import { DeviceContextBuilder } from 'src/devices/device-context/device-context.builder';
import {
  addressesReachNoNic,
  buildFallbackDhcpYaml,
  misattributedAddresses,
} from 'src/devices/netplan/netplan-builders';
import { derivePopulation, renderNetplanYaml } from 'src/devices/netplan/netplan-consolidated';
import { PrefixBootReadinessService } from 'src/ipam/prefix/prefix-boot-readiness.service';
import { PrefixRepository } from 'src/ipam/prefix/prefix.repository';
import { LoggerService } from 'src/logger/logger.service';
import { BootTrailService } from './boot-trail.service';

@Injectable()
export class DeviceBootReadinessService {
  constructor(
    @Inject(BootTrailService) private readonly bootTrail: Pick<BootTrailService, 'readForRecord'>,
    @Inject(PrefixRepository)
    private readonly prefixRepository: Pick<PrefixRepository, 'findBootPrefixForDevice' | 'getDhcpConfig'>,
    @Inject(PrefixBootReadinessService)
    private readonly prefixReadiness: Pick<PrefixBootReadinessService, 'check'>,
    @Inject(DeviceContextBuilder) private readonly contextBuilder: Pick<DeviceContextBuilder, 'build'>,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Logger(DeviceBootReadinessService.name) private readonly logger: Pick<LoggerService, 'warn'>,
  ) {}

  async evaluate(deviceId: string): Promise<DeviceBootReadiness> {
    const record = await BaremetalRecord.findByDeviceIdOrThrow(deviceId);
    const bmcAddress = ServerSpecHelper.ipmiIp(record.data);
    const trail = await this.bootTrail.readForRecord(record);

    const selected =
      trail.zoneId === null ? null : await this.prefixRepository.findBootPrefixForDevice(deviceId, trail.zoneId);
    const prefixFindings =
      selected !== null && trail.pxeMac !== null
        ? (await this.prefixReadiness.check(selected.id, { mac: trail.pxeMac, bmcAddress: bmcAddress ?? undefined }))
            .findings
        : null;
    const gateway =
      selected === null || trail.zoneId === null ? null : await this.gatewayDryRun(deviceId, selected.id, trail.zoneId);

    return deviceBootReadiness({
      deviceId,
      subject: record.data.name ?? deviceId,
      bmcAddress,
      trail,
      selected,
      prefixFindings,
      gateway,
    });
  }

  // renders the live netplan the bridge would and asks whether it is the wildcard DHCP fallback; a render that cannot run is reported as not evaluated, never as a pass
  private async gatewayDryRun(deviceId: string, prefixId: string, zoneId: string): Promise<GatewayDryRun | null> {
    try {
      const ctx = await this.contextBuilder.build(deviceId);
      const yaml = renderNetplanYaml(ctx, { phase: 'live' });
      // only the flat family matches every NIC by MAC; the bridge and vpc families place interfaces their own way
      const flat = derivePopulation(ctx) === 'flat';
      const [config, bridges] = await Promise.all([
        this.prefixRepository.getDhcpConfig(prefixId),
        readZoneDhcpHealth(this.redis, zoneId),
      ]);
      return {
        wouldFallBackToDhcp: yaml === buildFallbackDhcpYaml(),
        misattributedInterfaces: flat ? misattributedAddresses(ctx.device.interfaces) : [],
        addressesReachNoNic: flat && addressesReachNoNic(ctx.device.interfaces),
        prefixDhcpMode: config.dhcpMode,
        zoneServesDhcp: zoneServesDhcp(bridges),
      };
    } catch (error) {
      this.logger.warn(`Netplan dry-run for device ${deviceId} did not run: ${getErrorMessage(error)}`);
      return null;
    }
  }
}
