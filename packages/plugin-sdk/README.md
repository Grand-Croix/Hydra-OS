# @hydrahost/plugin-sdk

Contract types and helpers for Brokkr plugins. A plugin builds against this SDK, and the Brokkr hub supplies the copy that the plugin runs with.

## Install

Add the SDK as a peer dependency of your plugin:

```bash
pnpm add --save-peer @hydrahost/plugin-sdk
```

The SDK needs `zod` (`^3.24`) and `@ts-rest/core` (`^3.51`). A plugin with a NestJS backend also needs `@nestjs/common` (`^11`), and a plugin with a UI also needs `react` (`^19`). A plugin UI that navigates with the host router also needs `@tanstack/react-router` (`^1.158`).

The root entry point names types from `@nestjs/common` and `react`. A plugin that type-checks its dependencies (`skipLibCheck: false`) needs `@nestjs/common`, `react` and `@types/react` installed, even when it has no backend or no UI. With `skipLibCheck: true`, it needs only the peers that its own code imports.

## Entry points

| Import                          | Contents                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `@hydrahost/plugin-sdk`         | `definePlugin`, `defineFrontendPlugin`, `defineBrand`, the manifest and slot types, host service tokens |
| `@hydrahost/plugin-sdk/nest`    | NestJS helpers: `PublicRoute`, `PluginRateLimit`, `PluginOperatorGuard`                                 |
| `@hydrahost/plugin-sdk/react`   | `useSlotContributions` and `SlotContributionsContext` for plugin UI                                     |
| `@hydrahost/plugin-sdk/testing` | Helpers for plugin specs only                                                                           |

## Example

```ts
import { definePlugin } from '@hydrahost/plugin-sdk';
import { z } from 'zod';

export const greeterManifest = definePlugin({
  id: 'greeter',
  version: '1.0.0',
  configSchema: z.object({ greeting: z.string().default('hello') }),
});
export default greeterManifest;
```

## Stability

The SDK follows semver from 1.0.0. A minor release can add exports, optional manifest fields and slots, and the `ExtensionSlot` union can gain members. A minor release can mark an export deprecated, and only a later major release removes it.

These exports are `@experimental`. A minor release can change or remove them, and the changelog lists each such change under **Experimental**:

- `InventoryVisibilityFilterRegistry` and `OverlayNetworkRangeRegistry`
- `PLUGIN_ENABLED_IDS` and `PluginEnabledIds`
- `contract` on `PluginManifest` and `PluginFrontendManifest`
- `PLUGIN_SEALED_SECRETS`, `PluginSealedSecrets`, `PluginSecretActor`, `PluginSecretVersion`, `PluginSecretRevealStatus`, `PluginWriteDeviceSecretRequest`, `PluginRequestDeviceSecretRevealRequest`, `PluginDeviceSecretRevealStatusRequest` and `PluginWriteZoneSecretRequest`
- `PluginManifestBase`, `defineManifest`, and `operatorOnly` on `PluginManifest`
- `PluginSlotContributions`, `SlotContributions`, `SlotId`, `SlotKind`, `SlotDefinition`, `defineSlot`, `SlotContributionEntry` and `SlotContributionsReader`
- `NavItemSlotContribution`, `PageSlotContribution`, `BlockSlotContribution`, `ActionSlotContribution`, `ProviderSlotContribution` and `BannerSlotContribution`
- `pluginPath`
- `useSlotContributions` and `SlotContributionsContext` from `@hydrahost/plugin-sdk/react`
- `PluginRouteDef`, `PluginDeclaredRouteProps`, `PluginRawSearch`, `PluginRouteTable`, `defineRoutes`, and `routes` on `PluginFrontendModule`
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

## Documentation

- [Writing a plugin](https://brokkr.hydrahost.com/extend/writing-a-plugin)
- [Events, gates and host services](https://brokkr.hydrahost.com/extend/events-gates-and-host-services)
- [Installing plugins](https://brokkr.hydrahost.com/extend/installing-plugins)

## License

Apache-2.0
