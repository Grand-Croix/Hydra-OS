# @hydrahost/plugins-config

The hub's plugin registry. At boot it finds the plugin packages, merges their settings from presets,
the operator file and the environment, decides which plugins are enabled, and validates their
settings. The hub imports it once. A configuration error throws during that import, so the hub fails
boot instead of running with a broken plugin.

## Exports

The subpaths have different jobs. Only the root builds the registry when it is imported.

| Subpath      | Export                   | Content                                                                                                                                                                                                                           |
| ------------ | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.`          | default                  | One `{ plugin, enabled, settings }` entry for each discovered package that has a backend manifest, enabled or not                                                                                                                 |
| `.`          | `frontendKinds`          | The frontend kind of each enabled plugin, by plugin id. `GET /api/v1/plugins/enabled` returns it                                                                                                                                  |
| `.`          | `enabledFrontendPlugins` | The id, version and `operatorOnly` of each enabled plugin that has a frontend. `GET /api/v1/plugins/enabled` returns it as `plugins`                                                                                              |
| `.`          | `pluginStatus`           | The hub SDK version, the config layers in merge order and one row per discovered package with why it is on or off and the source of each setting, never a value. `GET /api/v1/plugins/status` returns it to the instance operator |
| `.`          | `contractBindings`       | The contract binding table: one row per contract, and per key of a `one-per-key` contract, with its provider, candidates and reason, plus the boot problems                                                                       |
| `.`          | `assertContractBindings` | The boot check. It throws a `ContractBindingError` that lists every fail-level problem. Otherwise it logs one `contract <id>: …` line per row and each notice                                                                     |
| `./frontend` | default                  | The frontend manifests from the generated barrel, in sidebar order. The web app imports it and mounts only the plugins that the hub reports as enabled                                                                            |
| `./config`   | `defineConfig`           | The typed helper for a TypeScript operator file. Its `types` condition points at the source `src/config.ts`, which an operator file in the repo imports by path, so it needs no build                                             |
| `./brand`    | `resolveBrand`           | The one enabled package with a `hydraos.brand` key, or `null` for the core Hydra OS brand. Two enabled brands throw. It loads no Nest code                                                                                        |
| `./docs`     | `resolvePluginDocs`      | The docs folder of each enabled package with a `hydraos.docs` key, by plugin id. It throws naming the package when the folder is missing. It loads no Nest code                                                                   |

The full BOSS edition needs two variables. `HYDRAOS_PLUGIN_MANAGED_EDITION_ENABLED=false` turns the
managed edition off, and `HYDRAOS_BASE_PRESET=` (empty) removes the base preset. The first alone
fails boot: the managed base preset binds the four policy contracts to `managed-edition`, and `bind`
refuses a disabled plugin. `HH_FORCE_BOSS=true` sets both through the launch release, and logs a
deprecation warning.

## How discovery works

```mermaid
flowchart TD
  deps["dependencies and optionalDependencies of plugins-config"] --> candidates["Candidate packages"]
  root["dependencies and optionalDependencies of the operator root"] --> candidates
  file["Operator file (hydraos.config.*)"] -->|"plugins[].package"| candidates
  candidates --> key{"hydraos key in package.json?"}
  key -->|"no key, or not installed"| skipped["Skipped. Boot fails if the operator file lists it"]
  key -->|yes| discovered["Discovered package: key, manifest"]
  discovered --> layers
  subgraph layers["Layers, lowest first"]
    direction TB
    presets["1. Base preset (HYDRAOS_BASE_PRESET)"] --> extends["2. Operator file extends"]
    extends --> plugins["3. Operator file plugins"]
    plugins --> overlay["4. HYDRAOS_PLUGIN_*_ENABLED and _SETTINGS"]
  end
  layers --> rule["Enable rule"]
  rule --> contracts["Contract bindings: bind and the prefer record"]
  contracts --> validate["Validate the settings of each enabled plugin"]
  validate --> registry["Registry: entries, frontendKinds and contracts"]
```

1. **Candidates.** The candidates are the `dependencies` and `optionalDependencies` of this package
   and of the operator root, plus each `package` that the operator file lists. There is no
   `node_modules` scan. `HYDRAOS_PLUGIN_ROOT` names the operator root. Without it, the root is
   `plugins/` beside `pnpm-workspace.yaml`, and a missing root holds no plugins. A package in both
   lists fails discovery, and the message names the package and the root.
2. **Key.** `src/discover.ts` resolves `<package>/package.json` and reads its `hydraos` key with
   `readHydraosPackageMeta` from `@hydrahost/plugin-sdk`. When the package's `exports` map does not
   export `package.json`, it resolves the package entry and walks up to the nearest `package.json`.
   Reading the key runs no plugin code.
   Before it validates a `hydraos` key, discovery checks the package's `@hydrahost/plugin-sdk` peer
   range against the hub's SDK version. A range that excludes it fails, so a key field from a later
   SDK reports the range and not a schema error. A package with no SDK peer passes, and a package
   with no key gets no range check.
   - A dependency without a key, such as the SDK or `zod`, is ignored without a log line.
   - A dependency that is not installed is skipped with `plugin <package> not installed — skipped`.
   - A package that a config layer lists (the base preset, an `extends` preset or the operator
     file) must be installed and must have a key. If not, boot fails and names the package and
     the layer.
3. **Manifest.** When the key has `backend`, discovery loads the default export of that subpath
   (`"."` for every plugin in this repo). It must be a plugin manifest whose `id` is the key's `id`.
   A load that throws fails boot, with one exception: a package that is statically disabled. That
   is when the highest layer that sets its `enabled` sets `false`, or when no layer sets `enabled`
   and the key says `enable: false`. A when-configured package with no explicit value is not
   statically disabled. Discovery
   logs one warning with the package and the first line of the error, and registers a stub
   manifest `{ id, version }` from the key and `package.json`. The stub has no `schemaName`,
   `migrationsDir`, `permissions` or `configSchema`, so the migrator, the permission merge and the
   settings validation all skip it. `loadPluginsConfig(undefined, { strict: true })`, which the hub
   image build runs, and the generator have no exception.

The key schema is `hydraosPackageMetaSchema` in `packages/plugin-sdk/src/package-meta.ts`. Its
`enable` field sets the default state. `rank` orders the frontends in the sidebar. `frontend.entry`
is the subpath that the generated barrel imports, and `frontend.kind` goes to `frontendKinds`.

## Layers

`src/hydraos-config.ts` merges the base preset, the `extends` presets and the operator file.
`src/assemble.ts` adds the overlay. The four layers merge by package name, and a higher layer wins.

| Order       | Layer                                                            | Applies                                                                                           |
| ----------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1 (lowest)  | The base preset, the package that `HYDRAOS_BASE_PRESET` names    | When the variable is not blank, also when no operator file exists                                 |
| 2           | The presets in the operator file's `extends`                     | In listed order. A later preset wins over an earlier one                                          |
| 3           | The operator file's `plugins`                                    | Always                                                                                            |
| 4 (highest) | `HYDRAOS_PLUGIN_<ID>_ENABLED` and `HYDRAOS_PLUGIN_<ID>_SETTINGS` | When the variable is set and not blank. `<ID>` is the plugin id in upper case, `-` changed to `_` |

A layer that sets `enabled` replaces it. `settings` objects merge key by key, and arrays and scalars
are replaced. For each contract, the `prefer` list of the highest layer replaces the lists below it.
`bind` merges by contract and key, as [Contract bindings](#contract-bindings) shows.

- The base preset applies whatever the state of managed-edition. The managed images name
  `@hydrahost/managed-edition/preset` at build time, and the open-source image leaves the variable
  blank. The managed preset extends `@hydrahost/preset-recommended`, the public preset that this
  package lists as a dependency. That preset is empty, so it changes no plugin state.

## Enable rule

```text
enabled = HYDRAOS_PLUGIN_<ID>_ENABLED ?? merged entry enabled ?? default from hydraos.enable
```

| `hydraos.enable`    | Default                                                               |
| ------------------- | --------------------------------------------------------------------- |
| `true` or absent    | Enabled                                                               |
| `false`             | Disabled                                                              |
| `"when-configured"` | Enabled when the plugin's `configSchema` parses the merged `settings` |

Each plugin schema reads its own environment variables through `envDefault` from
`@hydrahost/plugin-sdk`, so a when-configured plugin turns on when its variables are set. This
package reads no plugin variable.

After the rule:

1. A when-configured plugin whose settings fail stays disabled. It logs one warning that names the
   first failing field, but only when one of its own variables is set or the operator file or the
   overlay gives it settings. Its own variables are the first name of each `envDefault` that no
   other candidate schema reads. When nothing is set, it stays disabled without a log line.
2. A plugin that declares gates (`allowedGates`) fails boot instead of the warning when every failing
   field was given a value. A disabled gate plugin registers no handler, and the gate bus passes a
   gate that has no handler.
3. The settings of each enabled plugin must parse against its `configSchema`. If not, boot fails
   with `Plugin "<id>" config validation failed:` and one line for each issue.
4. When a plugin's `configSchema`, with its effects unwrapped, is an object, each merged settings
   key that the object does not define logs `plugin <id> ignores unknown setting <key> from
<layer>`. The layer is the base preset, the `extends` preset, the operator file path or the
   overlay variable that set the key. A plugin with no settings schema and non-empty settings logs
   `plugin <id> has no settings schema and ignores settings from <layer>`. The warnings never print
   a value, boot continues, and a stub entry skips both checks.

Boot also fails when two packages declare the same id, or when two ids map to the same `<ID>`. It
also fails when a manifest's `schemaName` is not `plugin_` plus the id with each `-` changed to
`_`, and the error names the plugin, the actual name and the expected name. An overlay variable
that names no discovered plugin logs a warning and is ignored.

## Contract bindings

`src/resolve-contracts.ts` turns the contract declarations of the enabled plugins and the `bind` and
`prefer` keys of the layers into one row for each contract. A `one-per-key` contract gets one row
for each key. `assemblePluginsConfig` runs it after the enable rule.

| Key      | Shape                                                                                      | Merge                                                     |
| -------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| `bind`   | `{ "<contract id>": "<plugin id>" }`, or `{ "<contract id>": { "<KEY>": "<plugin id>" } }` | The highest layer wins for each contract and for each key |
| `prefer` | `{ "<contract id>": ["<plugin id>", ...] }`                                                | The highest layer's list replaces the lower lists         |

```mermaid
flowchart TD
  row["One row for each contract, or for each key"] --> bound{"Does a bind entry name a candidate?"}
  bound -->|yes| bind["bind"]
  bound -->|no| count{"How many candidates?"}
  count -->|none| fallback["owner-fallback, or no-candidate"]
  count -->|"one or more, explicit selection"| explicit["explicit-unbound: boot fails"]
  count -->|"one, auto selection"| only["only-candidate"]
  count -->|"several, auto selection"| prefer{"Does a prefer entry name a candidate?"}
  prefer -->|yes| preferred["prefer"]
  prefer -->|no| contest["contest: boot fails"]
```

A `many` contract keeps every candidate (`every-candidate`), and each record picks its own. With
no candidate, its reason is `no-candidate`.

- Declaration problems (`A1` to `A11`) throw during assembly. The image build and every script
  that imports the registry fail on them.
- Binding problems (`B1` to `B8`, `R1`) wait for `assertContractBindings`, which only the hub and
  admin-api boot call. A script that imports the registry still runs.
- `bind` is strict in every layer, presets too: an entry that names a plugin that is not a candidate
  fails boot. `prefer` is lenient: an entry that is not a candidate logs an info line, and the next
  entry is tried.
- No message prints a setting value. The environment overlay sets no `bind` and no `prefer`.

## The generator

`scripts/generate-optional-frontend.mjs` runs before each compile of this package. The `typecheck`
and `dev` scripts run `generate`, and `build` runs `generate --schema`. The generator finds the same
candidates as discovery, so it loads the operator file, and a file that fails to load fails the
build. The generator writes four files in this package and, for an operator root, two files in
the root. None of them is committed.

```mermaid
flowchart LR
  keys["Keys of the candidate packages"] --> barrel["src/optional-frontend.generated.ts"]
  keys --> types["src/config-env.generated.d.ts"]
  keys --> css["src/plugin-sources.generated.css"]
  keys -->|"operator root only"| shim["<root>/.hydraos/frontends.generated.mjs"]
  shim --> barrel
  manifests["Manifests of the candidate packages"] -->|"--schema only"| schema["dist/hydraos.config.schema.json"]
  barrel --> frontend["./frontend, in sidebar order"]
  types --> config["./config, defineConfig"]
  css --> sources["./plugin-sources.css, Tailwind @source"]
  schema --> json["$schema in hydraos.config.json"]
```

| File                                                   | Content                                                                                                                       | Written by                      |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `src/optional-frontend.generated.ts`                   | `frontendManifests`: the manifest from the `frontend.entry` of each candidate whose key has `frontend`, by `rank`, then by id | Every run                       |
| `src/config-env.generated.d.ts`                        | One `import type {} from '<package>/config'` for each candidate that exports `./config`                                       | Every run                       |
| `src/plugin-sources.generated.css`                     | One Tailwind `@source` for each candidate whose key has `frontend`                                                            | Every run                       |
| `<root>/.hydraos/frontends.generated.mjs` and `.d.mts` | The frontend manifest of each operator-root package, which the barrel imports through a relative path                         | Every run with an operator root |
| `dist/hydraos.config.schema.json`                      | The JSON schema of the operator file, with the settings schema of each candidate                                              | `--schema` (`build`)            |

Only the schema runs plugin code. The other files come from the keys alone. The schema needs each
candidate's `configSchema`, so `--schema` loads every manifest, and only `build` passes it, after
the plugins are built.

### Sidebar order

The barrel lists the frontends by `hydraos.rank`, lowest first. A frontend without a rank comes
after the ranked ones, and a tie sorts by id. `src/frontend.ts` keeps that order, and the sidebar
renders it. A new plugin picks its place with `rank`, and no list in this package changes.

### Typed operator file

A TypeScript operator file imports `defineConfig` from `./packages/plugins-config/src/config.ts`
by path. The settings types reach it in three steps:

1. A plugin with a `configSchema` exports a type-only `./config` subpath. Its `config.d.ts`
   augments `PluginSettings` from `@hydrahost/plugin-sdk` under the plugin's package name with
   `z.input<typeof Schema>`, the shape that the schema accepts. A field with a default is optional.
2. The generator imports each `./config` subpath in `src/config-env.generated.d.ts`. `src/config.ts`
   references that file, so the augmentations join every program that imports `config.ts`.
3. `defineConfig` checks each entry. For a package in `PluginSettings`, a wrong type or an unknown
   setting is a compile error. Any other package accepts any settings.

Run `pnpm --filter @hydrahost/plugins-config generate` after you add a dependency or list a new
package, so the types file includes it.

### JSON schema

A JSON operator file gets the same check from an editor when its `$schema` names
`dist/hydraos.config.schema.json`. The hub image holds it at
`/app/packages/plugins-config/dist/hydraos.config.schema.json`. In a checkout,
`pnpm --filter @hydrahost/plugins-config build` writes it to `packages/plugins-config/dist/`. The
loader accepts and ignores `$schema`.

- The top level and each entry use the loader's own schemas, so a key that the loader rejects is an
  error.
- The `settings` of an entry follow the settings schema of its package, through an
  `if`/`then` rule per candidate. A package with no settings schema accepts any settings.
- The file has no defaults. The generator drops each Zod default without calling it, because an
  `envDefault` default reads the generator's environment and would write its values into the file.
- A pipe is described by its input side. An explicit `""` for an optional piped field passes, as
  it does at boot. An editor therefore does not flag a malformed value in such a field, but boot
  still validates it.

## Tests that pin this

| Behavior                                                                                                                                                                                                                                      | Test                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Each plugin directory has a key whose id is the directory name, and each `@hydrahost` dependency exports its `package.json`                                                                                                                   | `src/package-keys.spec.ts`                                                   |
| Candidates, the key read without plugin code, the exports fallback, keyless and missing packages, the disabled stub for a statically disabled package that throws on load, one row per source, and the boot failure for a when-configured one | `src/discover.spec.ts`                                                       |
| Layer order, the enable rule, warnings, gate failures, unknown settings keys, settings for a plugin without a schema, the `schemaName` rule, validation and duplicate ids                                                                     | `src/assemble.spec.ts`                                                       |
| Overlay variable names and values                                                                                                                                                                                                             | `src/overlay.spec.ts`                                                        |
| Operator file lookup, the base preset with and without an operator file, `extends`, the merge rules, the source layer of `enabled` and of each settings key, and the turbo inputs                                                             | `src/hydraos-config.spec.ts`                                                 |
| The exports, the boot log lines, the dropped legacy variables, the two-variable edition switch, `HH_FORCE_BOSS` with a managed edition that fails to load, and strict mode                                                                    | `src/index.spec.ts`                                                          |
| The registry for each environment of a generated matrix, public plugins only                                                                                                                                                                  | `src/registry-golden.spec.ts` and `src/__test__/registry-golden.public.json` |
| The built `dist` loads through `require()`                                                                                                                                                                                                    | `src/dist-loads.spec.ts`                                                     |
| The barrel order, the types file and the JSON schema: types, unknown keys, no defaults and pipes                                                                                                                                              | `src/generate.spec.ts`                                                       |
| `defineConfig` accepts typed settings and rejects a wrong type or an unknown setting. The package `typecheck` compiles it                                                                                                                     | `src/config.spec.ts`                                                         |
| The ranks keep today's sidebar order                                                                                                                                                                                                          | `src/package-keys.spec.ts`                                                   |
| The web app's frontend list follows rank, then id, and holds `webvm-terminal` in every tree                                                                                                                                                   | `apps/web/src/plugin-host/__test__/frontend-order.test.ts`                   |
| The plugin catalog table in the docs matches the keys                                                                                                                                                                                         | `apps/docs/scripts/plugin-catalog.test.mjs`                                  |

Internal builds add a golden for the proprietary plugins and a spec for the managed preset, in
`packages/managed-edition/src/__test__/`.
