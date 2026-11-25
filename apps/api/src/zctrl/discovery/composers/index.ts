import type { Type } from '@nestjs/common';
import type { Composer } from './composer.types';
import { EgressTypeComposer } from './egress-type.composer';
import { IpmiInterfaceComposer } from './ipmi-interface.composer';
import { LifecycleComposer } from './lifecycle.composer';
import { NetworkIpComposer } from './network-ip.composer';
import { StorageLayoutsComposer } from './storage-layouts.composer';
import { TeeComposer } from './tee.composer';

export const COMPOSERS: Type<Composer>[] = [
  LifecycleComposer,
  TeeComposer,
  IpmiInterfaceComposer,
  NetworkIpComposer,
  EgressTypeComposer,
  StorageLayoutsComposer,
];

export type { Composer } from './composer.types';
export {
  EgressTypeComposer,
  IpmiInterfaceComposer,
  LifecycleComposer,
  NetworkIpComposer,
  StorageLayoutsComposer,
  TeeComposer,
};
