# Proto contract changelog

Wire-compatibility log for the `brokkr.agent.v1` gRPC contract (`AgentService`,
bridge ↔ agent). External code generators and schema validators should update
in lockstep with entries here. All changes below are additive unless marked
**breaking**; `protocol_version` only bumps on breaking changes.

Keep the Zod envelopes in `packages/bridge-agent-protocol` in sync — the
`proto-zod-drift` test enforces message-name parity for every operation and
field-set parity for the hand-listed messages (storage/deploy disk options and
the `setup.*` inputs); other fields and envelope messages (e.g. `WorkRequest`)
are mirrored by hand.

## 2026-09-12 — agent bootstrap mode (protocol_version 1, additive)

- New `setup.bootstrapHost` operation (`SetupBootstrapHostInput`/
  `SetupBootstrapHostOutput` in `operations/setup.proto`) plus the
  `SetupHostVolume`, `SetupCaCertificate`, and `SetupBootstrapStepStatus`
  sub-messages: the agent takes a bare Ubuntu host to a configured Nomad
  client (pinned package installs, host prep, full nomad.hcl render when
  no config exists). Dispatched first in the setup bundle; idempotent
  with per-step changed/unchanged/deferred reporting.
- Zod counterpart registered in `@repo/bridge-agent-protocol`
  (`setup.bootstrapHost`), including the strict bare
  `bridge-{zone-uuid last 5}-{device-uuid last 5}` hostname gate at parse
  time (2026-10 naming decision; the env-suffixed FQDN form is retired).

## 2026-08-11 — bridge-bootstrap setup jobs (protocol_version 1, additive)

- New message-only file `operations/setup.proto` with the `setup.*`
  operation payloads for the DEB replacement: `SetupDeliverZoneFacts`,
  `SetupDeliverStaticSecrets`, `SetupDeliverNetbirdSetupKey`,
  `SetupDeliverVaultCredentials`, `SetupRotateSecret` (each with
  `Input`/`Output` pairs) plus the `SetupSecretKind` enum.
- Payloads ride as JSON-encoded `bytes` in the existing `WorkRequest`
  envelope like every other operation; no `AgentService` change.
- Zod counterparts registered in `@repo/bridge-agent-protocol`
  (`setup.deliverZoneFacts`, …); agent handlers are Phase-4 stubs that
  fail closed with `OPERATION_FAILED`.

## 2026-07-17 — agent tracing (protocol_version 1, additive)

- New RPC `AgentService.ReportTraces(TraceBatch) returns (ReportTracesAck)`:
  agent ships a pre-serialized OTLP `ExportTraceServiceRequest`; the bridge
  relays the bytes to its own OTLP endpoint. Best-effort — bridges without
  telemetry drop and ack; old bridges return `UNIMPLEMENTED`, which agents
  treat as a silent drop.
- New messages `TraceBatch { device_id = 1; otlp_traces = 2 }` and
  `ReportTracesAck {}`.
- `WorkRequest` gains W3C trace context: `traceparent = 7`, `tracestate = 8`
  (empty when the dispatching bridge runs with telemetry disabled; agents that
  don't understand tracing ignore both). Mirrored as optional fields on the
  Zod `WorkRequest` envelope.

## Baseline — protocol_version 1

`AgentService` as ported from the Python bridge-api: `OpenSession` (server
stream), `ReportResult`, `ReportProgress`, `ReportPartialResult`,
`FetchBundle` (server stream), `ReportLogs`, `RenewToken`, `PhoneHome`.
Operation payloads ride as JSON-encoded `bytes` validated against
`@repo/bridge-agent-protocol`.
