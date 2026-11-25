# @repo/agent-channel-client

Agent (device) side of the zone-controller ↔ agent gRPC channel, extracted from
`apps/live-agent` so the future zone-controller-host agent (the DEB replacement) can
reuse the same transport core (DEB / zone-service decoupling plan, Phase 3).

## What lives here (mechanism)

- `config.ts` — the agent YAML config schema, including the per-device bearer
  token model (`auth.token`) and `token_renew_interval_ms`.
- `connection/` — transport pool (`createTransportPool` + TLS material
  loading), bearer-token client interceptor, `TokenRenewer` (sliding-TTL
  renewal via `RenewToken`), backoff, `deriveGrpcAddress`, `/etc/hosts`
  block writer (`writeZctrlHostsBlock`), and the proto ⇄ Zod envelope adapter.
- `gen/` — `buf generate` output for `proto/brokkr/agent/v1` (this package
  owns the generated code; consumers import via `@repo/agent-channel-client/gen/...`).
- `logger.ts`, `errors.ts`, `dispatch-context.ts` — the structured JSON
  logger, error helpers, and the AsyncLocalStorage dispatch context they share.

## What stays in the consuming app (policy)

- Session orchestration (`session.ts`, `grpc-manager.ts`): registration,
  dispatch routing into operation handlers, phone-home, log/trace shipping.
  These weave app concerns (operations registry, telemetry relay) through the
  stream loop; splitting them is a follow-up once the hub-side consumer
  clarifies the seam.
- Operation handlers, plugin host, telemetry.

## Consumers

- `apps/live-agent` — the current device agent.
- (planned) the zone-controller-host agent installed by the setup-button flow.
