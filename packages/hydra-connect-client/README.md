# @repo/hydra-connect-client

The request and response schemas of the Hydra Connect instance API (register, heartbeat, events,
commands). This package is the one copy of them: the hub's `hydra-connect` plugin parses Hydra Connect's responses
with these schemas, and the Hydra Connect server builds its routes on them.

Schemas use `zod/v4` (the Zod 4 API inside BOSS's zod 3.25). The package depends on zod alone, with no ts-rest
routes, so the hub calls Hydra Connect with `fetch`.
