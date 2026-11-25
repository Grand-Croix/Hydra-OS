import { DynamicModule, Global, Module, Provider } from '@nestjs/common';

import { getRequestClientIp } from '../common/middleware/client-ip.context';
import { getApplicationConfig } from '../core/application.config';

import { createDefaultActiveZctrlIpsProvider } from './active-zctrl-ips-provider';
import { NetplanAtomService } from './netplan-atom.service';
import { netplanAddressExtractor } from './netplan-extract-addresses';
import { type ActiveZctrlIpsProvider, NetplanToKernelParamsService } from './netplan-to-kernel-params.service';
import {
  type AppConfigProvider,
  type ZctrlIpResolutionDeps,
  ZctrlIpResolutionService,
} from './zctrl-ip-resolution.service';

export const ACTIVE_ZCTRL_IPS_PROVIDER = Symbol('ActiveZctrlIpsProvider');
export const NETPLAN_KERNEL_PARAMS_FACTORY = Symbol('NetplanKernelParamsFactory');

export type NetplanKernelParamsFactory = (jobId: string) => NetplanToKernelParamsService;

export interface ZctrlNetworkModuleOptions {
  resolution?: Partial<ZctrlIpResolutionDeps>;
  activeZctrlIpsProvider?: ActiveZctrlIpsProvider;
}

export function appConfigProviderFromEnv(): AppConfigProvider {
  return { zctrlUrl: getApplicationConfig().zctrlUrl };
}

function buildResolutionProvider(options: ZctrlNetworkModuleOptions): Provider {
  return {
    provide: ZctrlIpResolutionService,
    useFactory: () =>
      new ZctrlIpResolutionService({
        netplanAddressExtractor,
        appConfig: appConfigProviderFromEnv(),
        requestClientIpProvider: getRequestClientIp,
        ...options.resolution,
      }),
  };
}

function buildActiveZctrlIpsProvider(options: ZctrlNetworkModuleOptions): Provider {
  return {
    provide: ACTIVE_ZCTRL_IPS_PROVIDER,
    useValue: options.activeZctrlIpsProvider ?? createDefaultActiveZctrlIpsProvider(),
  };
}

const netplanToKernelParamsProvider: Provider = {
  provide: NetplanToKernelParamsService,
  useFactory: (provider: ActiveZctrlIpsProvider) => new NetplanToKernelParamsService('', provider),
  inject: [ACTIVE_ZCTRL_IPS_PROVIDER],
};

const netplanKernelParamsFactoryProvider: Provider = {
  provide: NETPLAN_KERNEL_PARAMS_FACTORY,
  useFactory:
    (provider: ActiveZctrlIpsProvider): NetplanKernelParamsFactory =>
    (jobId: string) =>
      new NetplanToKernelParamsService(jobId, provider),
  inject: [ACTIVE_ZCTRL_IPS_PROVIDER],
};

// @Global: one ZctrlIpResolutionService for all injectors; local providers would shadow it with duplicates.
@Global()
@Module({
  providers: [
    NetplanAtomService,
    buildActiveZctrlIpsProvider({}),
    buildResolutionProvider({}),
    netplanToKernelParamsProvider,
    netplanKernelParamsFactoryProvider,
  ],
  exports: [
    NetplanAtomService,
    ZctrlIpResolutionService,
    NetplanToKernelParamsService,
    ACTIVE_ZCTRL_IPS_PROVIDER,
    NETPLAN_KERNEL_PARAMS_FACTORY,
  ],
})
export class ZctrlNetworkModule {
  static forRoot(options: ZctrlNetworkModuleOptions = {}): DynamicModule {
    return {
      module: ZctrlNetworkModule,
      global: true,
      providers: [
        NetplanAtomService,
        buildActiveZctrlIpsProvider(options),
        buildResolutionProvider(options),
        netplanToKernelParamsProvider,
        netplanKernelParamsFactoryProvider,
      ],
      exports: [
        NetplanAtomService,
        ZctrlIpResolutionService,
        NetplanToKernelParamsService,
        ACTIVE_ZCTRL_IPS_PROVIDER,
        NETPLAN_KERNEL_PARAMS_FACTORY,
      ],
    };
  }
}
