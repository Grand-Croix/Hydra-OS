# Changelog

All notable changes to `@hydrahost/plugin-sdk` are documented here. From 1.0.0
this package follows semver. A minor release can add exports, optional manifest
fields and slots, and the `ExtensionSlot` union can gain members. A minor release
can mark an export deprecated, and only a later major release removes it. Exports
tagged `@experimental` are the exception: a minor release can change or remove
them, and lists each such change under **Experimental**.
A minor release can raise the floor of an optional peer to the version that the hub ships.

## Unreleased

### Experimental

- The core contract `hydraos/zone-telemetry-policy/v1` (`ZoneTelemetryPolicy`), bound only
  through `bind`, with the core fallback `core-hub-telemetry` (hub zone Telemetry tab on).
- Three `ZoneSecretPurpose` literals on `PluginWriteZoneSecretRequest` and the zone-secret
  reveal routes were renamed to `SNMP_DEFAULT`, `NETRIS_CREDENTIALS` and `THANOS_CREDENTIALS`.
  The hub API now rejects their old literals with 400; plugins sending them must switch to
  the new names.

## 1.0.0

### Stability

- The package follows semver from this release. The preamble above states what a
  minor release can change.
- `@experimental` exports. A minor release can change or remove them:
  - `InventoryVisibilityFilterRegistry`, `OverlayNetworkRangeRegistry`
  - `PLUGIN_ENABLED_IDS`, `PluginEnabledIds`
  - `contract` on `PluginManifest` and `PluginFrontendManifest`
  - `PLUGIN_SEALED_SECRETS`, `PluginSealedSecrets`, `PluginSecretActor`,
    `PluginSecretVersion`, `PluginSecretRevealStatus`,
    `PluginWriteDeviceSecretRequest`, `PluginRequestDeviceSecretRevealRequest`,
    `PluginDeviceSecretRevealStatusRequest`, `PluginWriteZoneSecretRequest`
  - `defineManifest`, `PluginManifestBase`, and `operatorOnly` on `PluginManifest`
  - `PluginSlotContributions`, `SlotContributions`, `SlotId`, `SlotKind`,
    `SlotDefinition`, `defineSlot`, `SlotContributionEntry`, `SlotContributionsReader`,
    `NavItemSlotContribution`, `PageSlotContribution`, `BlockSlotContribution`,
    `ActionSlotContribution`, `ProviderSlotContribution`, `BannerSlotContribution`,
    `pluginPath`, and `SlotContributionsContext` and `useSlotContributions` from
    `@hydrahost/plugin-sdk/react`
  - `PluginRouteDef`, `PluginDeclaredRouteProps`, `PluginRawSearch`, `PluginRouteTable`,
    `defineRoutes`, and `routes` on `PluginFrontendModule`
  - `hydraosFrontendSlotsSchema`, `HydraosFrontendSlots`
  - `CORE_SLOTS`, `CoreSlotId`
  - `CORE_SLOT_REPLACEABLE`, `SlotRegionProps`, and `regions` on `PluginFrontendModule`
  - `PluginDocument`, `PluginDocumentHeaders`, and `documents` on `PluginManifest`
  - `ContractCardinality`, `ContractDefinition`, `defineContract`,
    `ContractImplementationMap`, `PluginContractImplementations`,
    `ContractImplementations`, `ContractId`, `ProvidedContract`,
    `ContractDeclarations`, `CORE_CONTRACTS`, `getContractToken`,
    `provideContract`, `PLUGIN_CONTRACTS`, `PluginContracts`,
    `ContractImplementationEntry`, `ContractChoice`, and `defines`, `provides`,
    `requires` and `optional` on `PluginManifest` and `PluginManifestBase`
  - `customerNotified` on `AbortDeferredOptions`
  - `GeocoderSearchRequest`, `GeocoderSuggestion`, `GeocoderResolveRequest`, `GeocoderProvider`,
    `CrmVisitorContext`, `CrmDemandRequest`, `CrmProvider`, `InstanceOperatorCandidate`,
    `InstanceOperatorPolicy`, `OrgTypePolicy`, `SupplyTenancyPolicy` and `CoreContractId`
  - `collectEnvSources`, and `source` on `EnvDefault`
- The root entry point names types from `@nestjs/common` and `react`. A consumer
  that type-checks with `skipLibCheck: false` needs `@nestjs/common`, `react` and
  `@types/react` installed.

### Added

- `@experimental` `customerNotified` on `AbortDeferredOptions`: a plugin that
  already told the customer why it aborted a deferred job passes `true`, and
  the host sends no failure notice for that job.

- `@experimental` `documents` on `PluginManifest`, with `PluginDocument` and
  `PluginDocumentHeaders`: pages that the hub serves with their own
  Cross-Origin-Opener-Policy, Cross-Origin-Embedder-Policy and CSP while the
  plugin is enabled. The hub checks each declaration at boot. It refuses a path
  outside `/<plugin id>`, a first path segment of `api`, `assets` or `plugins`,
  a header or header value outside the allowlist, and a file that is not an
  `.html` file of the web bundle.

- The core contracts in `CORE_CONTRACTS`, keyed by `CoreContractId` (`@experimental`):
  `hydraos/geocoder/v1` (`GeocoderProvider`), `hydraos/lead-capture/v1` (web, groups the
  `inventory-page-extras`, `inventory-item-cta` and `inventory-device-provision` slots),
  `hydraos/crm/v1` (`CrmProvider`), `hydraos/email-transport/v1` (`EmailSender`),
  `hydraos/east-west-fabric/v1` (`ClusterNetworkProvider`, one per key `ROCE`, `ETHERNET` or
  `INFINIBAND`), `hydraos/sdn-provider/v1` (`ClusterNetworkProvider`, many),
  `hydraos/operator-policy/v1` (`InstanceOperatorPolicy`), `hydraos/org-type-policy/v1`
  (`OrgTypePolicy`), `hydraos/supply-tenancy-policy/v1` (`SupplyTenancyPolicy`), and the presence
  contracts `hydraos/provision-approval/v1` and `hydraos/billing/v1`. The three policy contracts
  bind only through `bind`. The contract ids and the east-west keys are final.

- `@experimental` contracts. `defineContract` defines a contract with an id of
  the form `<owner>/<name>/v<major>`, a cardinality (`one`, `one-per-key` or
  `many`) and `runsOn` (`hub` or `web`). A plugin lists `defines`, `provides`,
  `requires` and `optional` once in `manifest.ts` (`ContractDeclarations`, which
  `PluginManifest` and `PluginManifestBase` extend), and its backend module gives
  the hub each implementation with `provideContract`. A plugin reads bindings
  through the `PLUGIN_CONTRACTS` token (`PluginContracts`).

- `@experimental` replacement of a core slot as a whole.
  `CORE_SLOT_REPLACEABLE` marks `dashboard-widget`.
  A plugin lists a marked slot under `frontend.slots.replaces` in its `hydraos`
  key and exports a renderer for it under `regions`, typed by `SlotRegionProps`.
  The renderer gets the host props of the slot and the contributions of the
  other plugins. The hub refuses to boot when two enabled plugins replace one
  slot.

- `@experimental` `CORE_SLOTS` and `CoreSlotId`: one definition per core slot
  id, with its kind and a description.

- `frontend.slots.defines` in the `hydraos` package key, read through the
  `@experimental` `hydraosFrontendSlotsSchema` and typed as the `@experimental`
  `HydraosFrontendSlots`. A plugin lists the `<plugin-id>/<name>` slots that it defines.
  The host accepts a contribution to such a slot only while the defining plugin is enabled.

- `@experimental` declared routes: `PluginRouteDef`, `PluginDeclaredRouteProps`, `PluginRawSearch`,
  `PluginRouteTable`, `defineRoutes` and the optional `routes` field of `defineFrontendModule`. The
  host matches `routes` in order under `/plugins/<id>/` and falls back to `rootRoute`.
- `@tanstack/react-router` (`^1.158.0`) is an optional peer dependency. A plugin that imports the
  router uses the single copy that the host provides.

- `@experimental` open slot registry. A plugin augments `PluginSlotContributions` to define
  slots under its `<plugin-id>/` prefix. `SlotContributions` and `SlotId` merge those slots with
  the core slots, so the `slots` map of `defineFrontendModule` accepts them. `defineSlot`,
  `SlotDefinition`, `SlotKind` and the six kind shapes (`NavItemSlotContribution`,
  `PageSlotContribution`, `BlockSlotContribution`, `ActionSlotContribution`,
  `ProviderSlotContribution` and `BannerSlotContribution`) describe a slot.
- `@experimental` `pluginPath(pluginId, path, params)` returns the URL of a plugin page.
- `@experimental` `@hydrahost/plugin-sdk/react` entry point with `useSlotContributions` and
  `SlotContributionsContext`, which read the `SlotContributionsReader` that the host provides.
  It is the only entry point that imports `react` at runtime.

- `defineManifest` and `PluginManifestBase` (`@experimental`). One `manifest.ts` holds the `id`,
  `version` and `operatorOnly` of a plugin, and both `definePlugin` and `defineFrontendPlugin`
  spread it, so the two halves cannot disagree.
- `@experimental` `PluginManifest.operatorOnly`: an optional mirror of
  `PluginFrontendManifest.operatorOnly`. The hub reports it in `GET /api/v1/plugins/enabled`. It
  gates no backend route.

- The `hydraos` package key refuses the plugin id `hydraos`. Core contracts own
  the `hydraos/` id prefix, so no plugin can take it.

- Optional `brand` field in the `hydraos` package key (`{ name, entry, icons? }`,
  type `HydraosBrandMeta`) and `defineBrand` with the `BrandModule` type. A brand
  plugin declares the product name, wordmark, mark and ASCII art the web app shows.
  Hubs on an older SDK reject the key, so a brand plugin needs a peer range that
  starts at the first release with this field.

- Optional `docs` field in the `hydraos` package key (`{ dir, label? }`): the MDX pages an
  enabled plugin contributes to the docs site. Hubs on an older SDK reject the key, so a plugin
  using it needs a peer range that starts at the first release with this field.

- `PLUGIN_SEALED_SECRETS` host token (`PluginSealedSecrets`). `writeDeviceSecret`
  seals operator-entered material to the device's zone and records the write
  against the `PluginSecretActor` the plugin passes, not the calling key. The host
  checks no permission, so the plugin must gate its callers.
  `listDeviceSecretVersions`, `requestDeviceSecretReveal` and
  `getDeviceSecretRevealStatus` expose the async reveal: request, then poll until
  `ready`. Only the requesting actor can read a reveal. `writeZoneSecret` seals
  zone-scoped secrets (`ZoneSecretPurpose`), with `ifAbsent` for get-or-create;
  `listZoneSecretVersions`, `requestZoneSecretReveal` and `getZoneSecretRevealStatus`
  mirror the device reveal for zones.
- `PLUGIN_FIREWALL_RENDERER` host token (`PluginFirewallRenderer`). Renders a
  device's firewall ruleset as ordered ufw or iptables command blocks. The host
  checks no permission, so the plugin must gate its callers.
- `PLUGIN_NETPLAN_PUBLISHER` host token (`PluginNetplanPublisher`). `refreshForDevice`
  re-renders a device's netplan and rewrites its live atom, plus the deploy atom on
  VPC zones, in the zone Redis. The host checks no permission, so the plugin must
  gate its callers.
- `PluginRenderNetplanRequest.ignoreOverride`, which renders the generated config
  even when an operator override is stored.

### Experimental

- `OverlayNetworkRangeRegistry` (`OverlayNetworkRangeProvider`). A plugin
  registers a named provider of its overlay VPN's peer range. No host code reads
  a registered provider today; the firewall renderer admits NetBird traffic by
  interface instead, which needs no peer range.

- `PluginRedisClient.setIfAbsent(key, value, ttlSeconds)` and `PluginRedisClient.del(key)`.
  `setIfAbsent` writes the key only when it is absent and resolves `true` when this
  call wrote it, so a plugin `@Cron` job can take a lock that one hub replica holds
  per tick. Test doubles typed as `PluginRedisClient` must add both methods.

- `inventory-device-provision` extension slot: the primary call to action on the
  authenticated inventory device provision page. While an enabled plugin
  contributes to it, the contribution renders in place of the default Provision
  submit. Slot props include server-derived `knownAccount` and `hasActiveInvite`.

- `PluginDeviceOpsRequests.requestRunGpuValidation` enqueues the `gpu_validation`
  saga, which runs the gpuval suite on a device in inventory and stores one report.
  `GPU_VALIDATION_PROFILES` and `GPU_VALIDATION_TIERS` list the accepted values.

### Removed

- **Breaking:** `DEFERRED_ABORT_CAUSE_OPERATOR_APPROVAL_REJECTED`,
  `DeferredAbortCause` and the `cause` option of `abortDeferred`. A plugin that
  already told the customer why the job ended passes
  `{ customerNotified: true }` instead.

- **Breaking:** the `address-autocomplete` slot, with `AddressAutocompleteSlotProps`
  and `AddressAutocompleteContribution`. The host renders its own address search
  and asks the hub for suggestions. A geocoder plugin provides the
  `hydraos/geocoder/v1` contract and implements `GeocoderProvider` instead.
  `ResolvedAddress` stays as the geocoder result type.

- **Breaking:** `PluginDeviceOpsRequests.requestRunBenchmarks` and
  `requestRunInferenceBenchmarks`, with their request and result types. Their
  sagas no longer exist; call `requestRunGpuValidation` instead.

- **Breaking:** `EXTENSION_SLOTS`. The stable `ExtensionSlot` union names the same
  slots, and the `@experimental` `CORE_SLOTS` adds each slot's kind and description.

### Changed

- `csp` on `PluginManifest` reaches the app policy only: the policy of every
  response that no plugin document claims. A plugin document gets the `csp` of
  its own `documents` entry and no plugin's `csp`. The hub refuses a CSP source
  that is empty or holds a space, `;` or `,`, and a directive that
  `PLUGIN_CSP_DIRECTIVES` does not name.

- Gate handlers with the same `priority` run in plugin id order, compared by
  UTF-16 code unit. They ran in registration order before.

- `provision.authorize` now runs **before** reservation/deployment create, so
  `payload.deploymentId` is always `''` at gate time. Handlers that previously
  looked up the deployment must use `deviceId` / `organizationId` instead — the
  real deployment ID is not available until after authorization. A new
  `manualBilling: boolean` field is required on the same payload.
- The peer dependencies are bounded to their current majors: `@nestjs/common`
  `^11`, `@ts-rest/core` `^3.51`, `react` `^19` and `zod` `^3.24`. An install
  that resolves a newer major of a peer now fails peer resolution.

## 0.2.0

### Added

- `PluginRateLimit` / `PluginRateLimitGuard` and the host-provided `PLUGIN_RATE_LIMITER` for atomic, plugin-scoped Redis limits.
- `PublicRoute` from `@hydrahost/plugin-sdk/nest` for controllers that intentionally bypass host authentication.
- `PluginOperatorGuard` and `PLUGIN_OPERATOR_ADMIN_ORG` from `@hydrahost/plugin-sdk/nest` for operator HTTP handlers.
- `SidebarNavContribution.popup?: boolean` — when set, the host opens the entry's
  `to` target in a popup window and never re-navigates a window that is still
  open, so its document state is preserved across clicks. Backward compatible:
  existing contributions omit it and behave exactly as before.

### Changed

- Invalid or colliding public frontend routes now disable only the affected plugins; unaffected plugins continue loading.

## 0.1.0

- Initial plugin SDK: `definePlugin` / `defineFrontendPlugin`, plugin manifests,
  UI extension slots, route metadata, plugin DB/config-token helpers.
