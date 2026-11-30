# @hydrahost/plugin-sdk

Contract types and helpers for Hydra OS plugins. A plugin builds against this SDK, and the Hydra OS hub supplies the copy that the plugin runs with.

## Install

Add the SDK as a peer dependency of your plugin:

```bash
pnpm add --save-peer @hydrahost/plugin-sdk
```

The SDK needs `zod` (`^3.24`) and `@ts-rest/core` (`^3.51`). A plugin with a NestJS backend also needs `@nestjs/common` (`^11`), and a plugin with a UI also needs `react` (`^19`). A plugin UI that navigates with the host router or declares routes also needs `@tanstack/react-router` (`^1.158`). The loader of a route gets the query client of the host, which has its type from `@tanstack/react-query` (`^5.90.20`).

The root entry point names types from `@nestjs/common`, `react` and `@tanstack/react-query`. A plugin that type-checks its dependencies (`skipLibCheck: false`) needs `@nestjs/common`, `react`, `@types/react` and `@tanstack/react-query` installed, even when it has no backend or no UI. With `skipLibCheck: true`, it needs only the peers that its own code imports.

## Entry points

| Import                          | Contents                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `@hydrahost/plugin-sdk`         | `definePlugin`, `defineFrontendPlugin`, `defineBrand`, the manifest and slot types, host service tokens |
| `@hydrahost/plugin-sdk/nest`    | NestJS helpers: `PublicRoute`, `PluginRateLimit`, `PluginOperatorGuard`                                 |
| `@hydrahost/plugin-sdk/react`   | `useSlotContributions` and `SlotContributionsContext` for plugin UI                                     |
| `@hydrahost/plugin-sdk/router`  | `createPluginRoutes` and `createPluginLinks` for the nested routes of a plugin UI                       |
| `@hydrahost/plugin-sdk/testing` | Helpers for plugin specs only                                                                           |

## Example

```ts
import { definePlugin } from '@hydrahost/plugin-sdk';
import { z } from 'zod';

export const greeterManifest = definePlugin({
  id: 'greeter',
  version: '1.0.0',
  configSchema: z.object({ greeting: z.string().default('hello') }),
  // full host client access through PLUGIN_PRISMA_CLIENT; needs the db:full grant in the hub's config
  dataAccess: 'full',
});
export default greeterManifest;
```

A plugin without `dataAccess` gets `PLUGIN_SCHEMA_DB` only: a client pinned to its own `schemaName`, with tagged `$queryRaw` and `$executeRaw`. Every gate in `allowedGates`, every CSP source in `csp` and `documents`, and `dataAccess: 'full'` is a capability item that the operator grants before the hub boots. `declaredCapabilities(manifest)` returns that list.

## Stability

The SDK follows semver from 1.0.0. A minor release can add exports, optional manifest fields and slots, and the `ExtensionSlot` union can gain members. A minor release can mark an export deprecated, and only a later major release removes it.

These exports are `@experimental`. A minor release can change or remove them, and the changelog lists each such change under **Experimental**:

- `InventoryVisibilityFilterRegistry` and `OverlayNetworkRangeRegistry`
- `PLUGIN_ENABLED_IDS` and `PluginEnabledIds`
- `contract` on `PluginManifest`
- `PLUGIN_SEALED_SECRETS`, `PluginSealedSecrets`, `PluginSecretActor`, `PluginSecretVersion`, `PluginSecretRevealStatus`, `PluginWriteDeviceSecretRequest`, `PluginRequestDeviceSecretRevealRequest`, `PluginDeviceSecretRevealStatusRequest` and `PluginWriteZoneSecretRequest`
- `PluginManifestBase`, `defineManifest`, and `operatorOnly` on `PluginManifest`
- `audience` on `PluginFrontendManifest`
- `PluginSlotContributions`, `SlotContributions`, `SlotId`, `SlotKind`, `SlotDefinition`, `defineSlot`, `SlotContributionEntry` and `SlotContributionsReader`
- `NavItemSlotContribution`, `PageSlotContribution`, `BlockSlotContribution`, `ActionSlotContribution`, `ProviderSlotContribution`, `BannerSlotContribution` and `SourceSlotContribution`
- `SECRET_RESPONSE` and `SecretResponse` from `@hydrahost/plugin-sdk/nest`
- `pluginPath`
- `useSlotContributions` and `SlotContributionsContext` from `@hydrahost/plugin-sdk/react`
- `routes` on `PluginFrontendModule`, `defineRoutes`, `PluginRouteTable`, `PluginRouteEntry`, `PluginRouteDef`, `PluginLazyRoute`, `PluginRouteHandle`, `PluginRouteOptions`, `PluginRouteLoadArgs`, `PluginRouteContext`, `PluginRouteLocation`, `PluginRouteStaticData`, `PluginBreadcrumbItem`, `PluginRouteErrorProps`, `PluginPathParams` and `PluginRawSearch`. `PluginDeclaredRouteProps` is removed: a page reads its params, search and loader data from the hooks of its route
- `createPluginRoutes` and `createPluginLinks` from `@hydrahost/plugin-sdk/router`, with `PluginLinkPath`, `PluginHrefPath`, `PluginLinkTarget`, `PluginLinkProps`, `PluginNavigateTarget` and `PluginRedirectTarget`
- `hydraosFrontendSlotsSchema` and `HydraosFrontendSlots`, the `slots` field of the `hydraos` key frontend
- `CORE_SLOTS` and `CoreSlotId`
- `CORE_SLOT_REPLACEABLE`, `SlotRegionProps`, and `regions` on `PluginFrontendModule`
- `PluginDocument`, `PluginDocumentHeaders` and `documents` on `PluginManifest`
- `defineContract`, `ContractDefinition`, `ContractCardinality`, `ContractId`, `ProvidedContract` and `ContractDeclarations`
- `ContractImplementationMap`, `PluginContractImplementations`, `ContractImplementations` and `CORE_CONTRACTS`
- `getContractToken`, `provideContract`, `PLUGIN_CONTRACTS`, `PluginContracts`, `ContractImplementationEntry` and `ContractChoice`
- `defines`, `provides`, `requires` and `optional` on `PluginManifest` and `PluginManifestBase`. `PluginManifest` is stable, and these four fields come from the `@experimental` `ContractDeclarations`
- `customerNotified` on `AbortDeferredOptions`
- `GeocoderSearchRequest`, `GeocoderSuggestion`, `GeocoderResolveRequest` and `GeocoderProvider`
- `CrmVisitorContext`, `CrmDemandRequest` and `CrmProvider`
- `InstanceOperatorCandidate`, `InstanceOperatorPolicy`, `OrgTypePolicy`, `SupplyTenancyPolicy`, `ZoneTelemetryPolicy` and `CoreContractId`
- `collectEnvSources`, and `source` on `EnvDefault`. `EnvDefault` is stable, and `source` is `@experimental`
- `extendIfValue`, `deleteIfValue` and `expire` on `PluginRedisClient`. `PluginRedisClient` is stable, and these three members are `@experimental`
- `dataAccess` on `PluginManifest`
- `staffCsp` on `PluginManifest`
- `CAPABILITY_KINDS`, `CAPABILITY_ITEM_PATTERN`, `CapabilityKind`, `CapabilityItem`, `CapabilitySource`, `isCapabilityItem` and `declaredCapabilities`
- `routePolicy` on `PluginManifest`, `RouteAudience`, `GatedRouteAudience` and `PluginRoutePolicy`
- `pathAliases` on `PluginManifest`, `PATH_ALIAS_METHODS`, `PathAliasMethod` and `PluginPathAlias`
- `PLUGIN_SCHEMA_DB`, `PluginSchemaDb`, `PluginSchemaTransactionalDb` and `PluginTransactionOptions`
- `createTestRequestContext` from `@hydrahost/plugin-sdk/testing`
- `PluginPermissionScope`, and `scope` on `PluginPermissionDefinition`. `PluginPermissionDefinition` is stable, and `scope` is `@experimental`
- `StaffCandidate`, `StaffPolicy` and `organizationSsoProviderId`
- `PluginAuditPayload`, and `requestId`, `isStaff`, `isOperatorAudience`, `permissions`, `hasPermission`, `requireStaff` and `buildAuditPayload` on `PluginRequestContext`. `PluginRequestContext` is stable, and these seven members are `@experimental`
- `PLUGIN_AUDIT`, `PluginAudit`, `PluginAuditEntry` and `PluginAuditJsonValue`
- `PLUGIN_DEVICE_FACTS`, `PluginDeviceFacts` and `DeviceFacts`: read the device an event names

## Documentation

- [Writing a plugin](https://brokkr.hydrahost.com/docs/extend/writing-a-plugin)
- [Events, gates and host services](https://brokkr.hydrahost.com/docs/extend/events-gates-and-host-services)
- [Installing plugins](https://brokkr.hydrahost.com/docs/extend/installing-plugins)

## License

Apache-2.0
