# @repo/hub-bridge-protocol

Zod schemas and names for the BullMQ wire between the hub (`apps/api`) and the bridge (`apps/bridge`).

## What lives here

- `CORE_SAGA_NAMES` is the one list of core saga names on the wire. Plugin sagas use the `plugin:<plugin id>:<saga>` form from `@hydrahost/plugin-sdk`.
- `CORE_SAGA_PAYLOAD_SCHEMAS` holds one decision per core saga. A Zod schema in this table is the shared payload contract, and the hub parses the payload with it before it enqueues the saga. The value `'bridgeOwned'` means that the schema still lives beside the bridge saga. The bridge parses every payload with the schema that its saga definition carries.
- `jobResultEnvelopeSchema` parses every `job.result` a bridge writes to `results:inbox`. It keeps fields it does not declare, so a newer bridge can add a field before the hub reads it.
- `teeConfigStepResultSchema` parses the `tee_config` step result.
- `BridgePresenceHashSchema` parses the presence hash each bridge writes at `bridge:instance:<id>`. The bridge type-checks the hash it writes against `BridgePresenceHashInput`.

## Placement

- Cohesion: both apps must agree on these facts, and no other package owns them. `@repo/bridge-agent-protocol` holds the bridge-agent gRPC wire. This package is its hub-bridge sibling.
- Consumers: `apps/api` and `apps/bridge`. `@repo/lifecycle` may import its types. Browser code and `@repo/api-client` do not import it.
- Dependency edges: it depends on `zod` only. It imports no `@repo/database`, no Nest and no `node:` module, so it forms no cycle and never reaches the browser. Code under `apps/bridge/src/redfish` does not import it.
- Harness: `tsc` builds it to `dist/`, and both `require` and `import` resolve to `dist/`. Types resolve to `src/`. Turbo builds it through `^build` before every app build, typecheck and test. Its `.public-paths` entry makes it public. `apps/api/Dockerfile` checks that it resolves in the deployed api tree, and the bridge image builds it through turbo.

## Wire rules

- Wire keys are snake_case.
- A receiver accepts a new optional field one release before a sender emits it.
