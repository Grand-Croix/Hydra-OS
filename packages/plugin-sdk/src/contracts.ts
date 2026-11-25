import type { Provider, Type } from '@nestjs/common';

import type { ClusterNetworkProvider } from './cluster-provider';
import type {
  InstanceOperatorPolicy,
  OrgTypePolicy,
  StaffPolicy,
  SupplyTenancyPolicy,
  ZoneTelemetryPolicy,
} from './core-policies';
import type { CrmProvider } from './crm';
import type { EmailSender } from './email-transport';
import type { GeocoderProvider } from './geocoder';
import type { SlotId } from './slots';

/** @experimental */
export type ContractCardinality = 'one' | 'one-per-key' | 'many';

/** `id` is `<owner>/<name>/v<major>`, owned by `hydraos` for core and the plugin id otherwise. A presence contract takes no implementation: only `provider()` reads it.
 * @experimental */
export type ContractDefinition<Id extends string = string> =
  | {
      id: Id;
      cardinality: 'one';
      runsOn: 'hub' | 'web';
      selection?: 'auto' | 'explicit';
      fallback?: string;
      slots?: readonly SlotId[];
      presence?: true;
    }
  | { id: Id; cardinality: 'one-per-key'; runsOn: 'hub'; keys?: readonly string[] }
  | { id: Id; cardinality: 'many'; runsOn: 'hub' };

/** @experimental */
export function defineContract<const Id extends `${string}/${string}/v${number}`>(
  definition: ContractDefinition<Id>,
): ContractDefinition<Id> {
  return definition;
}

/** Core contract ids, each mapped to the type that its providers implement. A web or presence contract maps to `never`.
 * @experimental */
export interface ContractImplementationMap {
  'hydraos/geocoder/v1': GeocoderProvider;
  'hydraos/lead-capture/v1': never;
  'hydraos/crm/v1': CrmProvider;
  'hydraos/email-transport/v1': EmailSender;
  'hydraos/east-west-fabric/v1': ClusterNetworkProvider;
  'hydraos/sdn-provider/v1': ClusterNetworkProvider;
  'hydraos/operator-policy/v1': InstanceOperatorPolicy;
  'hydraos/org-type-policy/v1': OrgTypePolicy;
  'hydraos/supply-tenancy-policy/v1': SupplyTenancyPolicy;
  'hydraos/zone-telemetry-policy/v1': ZoneTelemetryPolicy;
  'hydraos/staff-policy/v1': StaffPolicy;
  'hydraos/provision-approval/v1': never;
  'hydraos/billing/v1': never;
}

/** @experimental */
export type CoreContractId = keyof ContractImplementationMap;

/** `<plugin-id>/<name>/v<major>` ids that plugins add by declaration merging, each mapped to its implementation type.
 * @experimental */
export interface PluginContractImplementations {} // eslint-disable-line @typescript-eslint/no-empty-object-type

/** @experimental */
export interface ContractImplementations extends ContractImplementationMap, PluginContractImplementations {}

/** @experimental */
export type ContractId = keyof ContractImplementations & string;

/** @experimental */
export type ProvidedContract = ContractId | { contract: ContractId; key: string };

/** The contract fields of `manifest.ts`. The hub reads them from the backend manifest.
 * @experimental */
export interface ContractDeclarations {
  defines?: readonly ContractDefinition[];
  provides?: readonly ProvidedContract[];
  requires?: readonly ContractId[];
  optional?: readonly ContractId[];
}

/** One definition per core id. It does not compile when an id has no definition, or when a presence or web flag disagrees with its `never` row.
 * @experimental */
export const CORE_CONTRACTS = {
  'hydraos/geocoder/v1': { id: 'hydraos/geocoder/v1', cardinality: 'one', runsOn: 'hub' },
  'hydraos/lead-capture/v1': {
    id: 'hydraos/lead-capture/v1',
    cardinality: 'one',
    runsOn: 'web',
    slots: ['inventory-page-extras', 'inventory-item-cta', 'inventory-device-provision'],
  },
  'hydraos/crm/v1': { id: 'hydraos/crm/v1', cardinality: 'one', runsOn: 'hub' },
  'hydraos/email-transport/v1': {
    id: 'hydraos/email-transport/v1',
    cardinality: 'one',
    runsOn: 'hub',
    fallback: 'core-smtp',
  },
  'hydraos/east-west-fabric/v1': {
    id: 'hydraos/east-west-fabric/v1',
    cardinality: 'one-per-key',
    runsOn: 'hub',
    keys: ['ROCE', 'ETHERNET', 'INFINIBAND'],
  },
  'hydraos/sdn-provider/v1': { id: 'hydraos/sdn-provider/v1', cardinality: 'many', runsOn: 'hub' },
  'hydraos/operator-policy/v1': {
    id: 'hydraos/operator-policy/v1',
    cardinality: 'one',
    runsOn: 'hub',
    selection: 'explicit',
    fallback: 'core-designation',
  },
  'hydraos/org-type-policy/v1': {
    id: 'hydraos/org-type-policy/v1',
    cardinality: 'one',
    runsOn: 'hub',
    selection: 'explicit',
    fallback: 'core-demand-customer',
  },
  'hydraos/supply-tenancy-policy/v1': {
    id: 'hydraos/supply-tenancy-policy/v1',
    cardinality: 'one',
    runsOn: 'hub',
    selection: 'explicit',
    fallback: 'core-single-supply',
  },
  'hydraos/zone-telemetry-policy/v1': {
    id: 'hydraos/zone-telemetry-policy/v1',
    cardinality: 'one',
    runsOn: 'hub',
    selection: 'explicit',
    fallback: 'core-hub-telemetry',
  },
  'hydraos/staff-policy/v1': {
    id: 'hydraos/staff-policy/v1',
    cardinality: 'one',
    runsOn: 'hub',
    selection: 'explicit',
    fallback: 'core-no-staff',
  },
  'hydraos/provision-approval/v1': {
    id: 'hydraos/provision-approval/v1',
    cardinality: 'one',
    runsOn: 'hub',
    presence: true,
  },
  'hydraos/billing/v1': { id: 'hydraos/billing/v1', cardinality: 'one', runsOn: 'hub', presence: true },
} satisfies {
  readonly [K in CoreContractId]: ContractDefinition<K> &
    ([ContractImplementationMap[K]] extends [never]
      ? { presence: true } | { runsOn: 'web' }
      : { runsOn: 'hub'; presence?: never });
};

/** @experimental */
export function getContractToken(id: string, key?: string): symbol {
  return Symbol.for(`@hydrahost/plugin-sdk/contract/${id}${key === undefined ? '' : `#${key}`}`);
}

/** A backend-module Nest provider that gives the hub this plugin's implementation of `id`. List it beside the class.
 * @experimental */
export function provideContract<K extends ContractId>(
  id: K,
  implementation: Type<ContractImplementations[K]>,
  options?: { key?: string },
): Provider {
  return { provide: getContractToken(id, options?.key), useExisting: implementation };
}
