import { access, stat } from 'node:fs/promises';
import { basename } from 'node:path';

import { Inject, Injectable } from '@nestjs/common';

import { getAgentAuthConfig } from '../auth/agent-auth.config.js';
import { AgentTokenService } from '../auth/agent-token.service.js';
import { BridgeIpResolutionService } from '../bridge-network/bridge-ip-resolution.service.js';
import {
  getAllBridgeHostnames,
  getBridgeHostsEntriesForClient,
  getBridgeRegistrySnapshot,
} from '../bridge-network/bridge-registry-reader.js';
import { fetchLiveNetplanForInitrd } from '../bridge-network/initrd-netplan.js';
import { NetplanAtomService } from '../bridge-network/netplan-atom.service.js';
import { RedisService } from '../common/redis/redis.service.js';
import type { EnqueueRenderRequest } from '../device-record/atom/atom-fetcher.js';
import { getAtom, readAtom } from '../device-record/atom/atom-fetcher.js';
import {
  enforceClientBinding,
  evaluateClientBinding,
  resolveClientBindingMode,
} from '../device-record/client-device-binding.js';
import type { DeviceRecord } from '../device-record/device-record.schema.js';
import {
  DEVICE_RECORD_RENDER_ENQUEUER,
  DeviceRecordService,
  isResolveOutcome,
} from '../device-record/device-record.service.js';
import type { AtomFetcherLike, GetAtomParams } from '../devices/device.service.js';
import { createDeviceService } from '../devices/device.service.js';
import { getLeaderConfig } from '../leader-election/leader-election.config.js';

import { agentBootstrapAppendix } from './agent-bootstrap-appendix.js';
import { createBrokkrDiscoveryInitrdService } from './brokkr-discovery-initrd.service.js';
import {
  type AgentBootstrapGrant,
  createInitrdServingService,
  type DeviceInitrdBuild,
  parseBuildName,
} from './initrd-serving.service.js';

export interface InitrdServingLike {
  findInitrdFile(buildName?: string | null): Promise<string | null>;
  buildDeviceInitrdOnDemand(buildName: string, clientIp?: string): Promise<DeviceInitrdBuild>;
  scheduleDelayedCleanup(path: string, delay?: number): NodeJS.Timeout;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export const STANDARD_INITRD_TYPES = ['brokkr-live.img', 'bridge-agent.img'];

export interface ResolvedInitrdDownload {
  initrdFile: string | null;
  scheduleCleanup: boolean;
  // per-device builds embed live secrets (agent token, phone-home creds, SSH keys) and must be served uncacheable
  secretBearing: boolean;
}

export interface ResolvedInitrdByPath extends ResolvedInitrdDownload {
  invalidBuildName: boolean;
  // newc archive carrying a fresh single-use bootstrap token, served after the token-less image bytes
  appendix: Buffer | null;
}

@Injectable()
export class InitrdOrchestrationService {
  constructor(
    private readonly redis: RedisService,
    private readonly deviceRecord: DeviceRecordService,
    private readonly netplanAtom: NetplanAtomService,
    private readonly bridgeIpResolver: BridgeIpResolutionService,
    private readonly agentTokens: AgentTokenService,
    @Inject(DEVICE_RECORD_RENDER_ENQUEUER)
    private readonly renderEnqueuer: EnqueueRenderRequest,
  ) {}

  async resolveDefaultDownload(jobId: string, buildName: string | null): Promise<ResolvedInitrdDownload> {
    // C2: per-device images go only through resolveDownloadByPath, which binds them to the client; iPXE never asks here.
    if (buildName?.startsWith('brokkr-discovery-')) {
      return { initrdFile: null, scheduleCleanup: false, secretBearing: false };
    }
    const service = await this.createServingService(jobId);
    const file = await service.findInitrdFile(buildName);
    const exists = file !== null && (await pathExists(file));
    return { initrdFile: exists ? file : null, scheduleCleanup: false, secretBearing: false };
  }

  async resolveDownloadByPath(
    jobId: string,
    buildName: string,
    clientIp: string,
    method = 'GET',
  ): Promise<ResolvedInitrdByPath> {
    if (basename(buildName) !== buildName) {
      return { initrdFile: null, scheduleCleanup: false, secretBearing: false, invalidBuildName: true, appendix: null };
    }
    const isInventoryInitrd = buildName.startsWith('brokkr-discovery-') && buildName.endsWith('.img');
    if (!(STANDARD_INITRD_TYPES.includes(buildName) || isInventoryInitrd)) {
      return { initrdFile: null, scheduleCleanup: false, secretBearing: false, invalidBuildName: true, appendix: null };
    }

    const service = await this.createServingService(jobId);
    let grant: AgentBootstrapGrant | null = null;
    if (isInventoryInitrd) {
      // C2: the image embeds this device's live secrets, so serve it only to that device (DHCP lease first, netplan
      // second). Observe mode until telemetry says enforcing is safe — see client-device-binding.ts.
      if (!(await this.clientMayFetchDeviceImage(buildName, clientIp, jobId))) {
        return {
          initrdFile: null,
          scheduleCleanup: false,
          secretBearing: false,
          invalidBuildName: false,
          appendix: null,
        };
      }
      const build = await service.buildDeviceInitrdOnDemand(buildName, clientIp);
      // A bootstrap-mode image carries no credential of its own, so a stale file without a fresh grant cannot boot.
      if (!build.ready && getAgentAuthConfig().bootstrapEnabled) {
        return {
          initrdFile: null,
          scheduleCleanup: false,
          secretBearing: false,
          invalidBuildName: false,
          appendix: null,
        };
      }
      grant = build.grant;
    }

    const file = await service.findInitrdFile(buildName);
    let appendix: Buffer | null = null;
    if (file !== null && isInventoryInitrd) {
      service.scheduleDelayedCleanup(file);
      // HEAD only sizes the image, so it must not mint a token or supersede one already handed out.
      if (grant !== null && method !== 'HEAD') {
        const token = await this.agentTokens.mintBootstrap(grant.grants, grant.subjectId, jobId);
        appendix = agentBootstrapAppendix((await stat(file)).size, token);
      }
    }
    const perDevice = isInventoryInitrd;
    return {
      initrdFile: file,
      scheduleCleanup: perDevice,
      secretBearing: perDevice,
      invalidBuildName: false,
      appendix,
    };
  }

  // C2: a first-boot device's build name carries only its MAC, which is exactly what the DHCP lease can prove.
  // Returns whether to serve, honouring observe/enforce mode.
  private async clientMayFetchDeviceImage(buildName: string, clientIp: string, jobId: string): Promise<boolean> {
    const parsed = parseBuildName(buildName);
    const mode = resolveClientBindingMode();
    if (parsed === null) {
      // The name identifies no device, so no caller can prove it owns the image. The raw name stays out of the log.
      const context = { route: 'initrd', clientIp, subject: 'unparseable-build-name', jobId };
      return enforceClientBinding({ bound: false, reason: 'unknown-subject' }, mode, context);
    }

    const evidence = await evaluateClientBinding(
      {
        getRaw: (key, lookupJobId) => this.redis.get(key, lookupJobId),
        resolveDeviceIdByMac: async (mac, lookupJobId) => {
          const record = await this.deviceRecord.resolveByPointerOnly({ mac }, lookupJobId);
          return isResolveOutcome(record) ? null : record.id;
        },
        getNetplan: (deviceId, lookupJobId) => this.netplanAtom.getLiveNetplan(deviceId, { jobId: lookupJobId }),
      },
      { clientIp, deviceId: parsed.deviceId, mac: parsed.discoveryMac },
      jobId,
    );

    return enforceClientBinding(evidence, mode, {
      route: 'initrd',
      clientIp,
      subject: buildName,
      jobId,
    });
  }

  private atomFetcher(): AtomFetcherLike {
    return {
      getAtom: <T>(params: GetAtomParams<T>) =>
        getAtom({
          cache: this.redis,
          enqueueRenderRequest: this.renderEnqueuer,
          bridgeId: getLeaderConfig().instanceId,
          domain: params.domain,
          entityId: params.entityId,
          atomKey: params.atomKey,
          valueSchema: params.valueSchema,
          jobId: params.jobId,
        }),
      readAtom: (key, valueSchema, jobId) => readAtom(this.redis, key, valueSchema, { jobId }),
    };
  }

  async createServingService(jobId: string): Promise<InitrdServingLike> {
    const agentBootstrap = getAgentAuthConfig().bootstrapEnabled;
    return createInitrdServingService(jobId, {
      cache: this.redis,
      agentBootstrap,
      resolveDeviceRecordByMac: async (mac, resolveJobId): Promise<DeviceRecord | null> => {
        const result = await this.deviceRecord.resolveDevice({ mac }, { jobId: resolveJobId });
        return isResolveOutcome(result) ? null : result;
      },
      getDeviceById: async (deviceId, deviceJobId) => {
        const deviceService = await createDeviceService(deviceJobId, {
          cache: this.redis,
          atomFetcher: this.atomFetcher(),
          getLiveNetplan: (id, netplanJobId) => this.netplanAtom.getLiveNetplan(id, { jobId: netplanJobId }),
        });
        const fetched = await deviceService.getDeviceById(deviceId);
        return Object.keys(fetched).length === 0 ? null : fetched;
      },
      buildBrokkrDiscoveryInitrd: async (buildJobId, deviceId, deviceData, outputName, clientIp, rescueKeys) => {
        const buildService = await createBrokkrDiscoveryInitrdService(buildJobId, {
          fetchLiveNetplanForInitrd: (id, netplanJobId) =>
            fetchLiveNetplanForInitrd(this.netplanAtom, id, { jobId: netplanJobId }),
          createBridgeIpResolutionService: async () => this.bridgeIpResolver,
          getBridgeHostsEntriesForClient: (clientIp2, registryJobId, fallbackAddr) =>
            getBridgeHostsEntriesForClient(this.redis, clientIp2, { jobId: registryJobId, fallbackAddr }),
          getAllBridgeHostnames: (registryJobId) => getAllBridgeHostnames(this.redis, { jobId: registryJobId }),
          getBridgeRegistrySnapshot: (registryJobId) => getBridgeRegistrySnapshot(this.redis, { jobId: registryJobId }),
          agentTokens: this.agentTokens,
          agentBootstrap,
        });
        await buildService.buildBrokkrDiscoveryInitrd(
          buildJobId,
          deviceId,
          deviceData,
          outputName,
          clientIp,
          rescueKeys,
        );
      },
    });
  }
}
