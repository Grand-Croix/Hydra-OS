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

## 2026-11-07 — two-stage network config delivery (protocol_version 1, additive)

- New `setup.collectNetworkPath` operation (`SetupCollectNetworkPathInput`/
  `SetupCollectNetworkPathOutput`): the hub asks which interface carries the
  agent's traffic to the hub (`hub_address` in; `interface`, `via`,
  `source_address` out). The hub stores the answer and carves that interface
  out of later netplan renders. Old agents return `UNKNOWN_OPERATION`; a hub
  that gets that falls back to single-file delivery.
- `SetupDeliverNetworkConfigInput` gains three fields: `protected_netplan_yaml`
  (4, file B: the protected interface and its dependents; empty keeps the
  single-file semantics), `trial_timeout_s` (5, default 120) and
  `protected_interface` (6). Old agents ignore the unknown fields and apply
  `netplan_yaml` alone, so a hub must send the full render in `netplan_yaml`
  unless the agent is known to speak the two-stage form.
- `SetupNetworkConfigStepStatusKind` gains `PENDING` (3), `CONFIRMED` (4),
  `REVERTED` (5) and `UNKNOWN` (6); `SetupNetworkConfigStep.step` gains the
  names `stage_a` and `stage_b`. `detail` conventions per status are
  documented on the message (never payload content).

## 2026-11-06 — retire AppRole credential delivery (protocol_version 1, **breaking**)

- **Breaking:** `setup.deliverVaultCredentials` (`SetupDeliverVaultCredentialsInput`/`Output`) is
  removed. Hub-proxied issuance left the delivered AppRole file with no reader on the host; an old
  hub dispatching it to a new agent gets `UNKNOWN_OPERATION`. Roll the hub and agent out together
  (new hub + old agent is safe — the old agent simply never receives the job again).
- **Breaking:** `SetupSecretKind.SETUP_SECRET_KIND_VAULT_SECRET_ID` (value 5) is removed; the
  number and name are reserved. A `setup.rotateSecret` with `secret = "vault_secret_id"` now fails
  schema validation on both sides.
- The zone record's AppRole pair (`role_id` / `secret_id`) is unchanged: `nomad_create_from_role`
  in `SetupDeliverZoneFactsInput` / `SetupBootstrapHostInput` still carries the `role_id` because
  the per-zone JWT role is named after it. Only the on-host delivery of the pair retires.

## 2026-11-06 — bootstrap step "skipped" outcome (protocol_version 1, additive)

- `SetupBootstrapStepStatusKind` gains `SETUP_BOOTSTRAP_STEP_STATUS_KIND_SKIPPED = 4`
  (JSON wire `"skipped"`): the step does not apply to this host and `detail` names
  why. First user is the `bmc-credentials` bootstrap step on hosts without an
  in-band BMC (containers, VMs, boards with no IPMI stack).

## 2026-11-06 — agent reports Nomad mTLS material presence (protocol_version 1, additive)

- `AgentRegistration` field 9 (`optional bool nomad_certs_present`): the agent states whether the
  on-host files `setup.deliverNomadCerts` writes are present. Presence-aware: an agent that omits it
  (device agents, older builds) gets the server's ledger-only reuse behaviour; `false` makes the
  server issue fresh material even when its ledger says the bridge was served recently.

## 2026-11-04 — interactive console stream (protocol_version 1, additive)

- New `AgentService.ConsoleStream(stream ConsoleFrameEnvelope) returns (stream ConsoleFrameEnvelope)`:
  the first agent-initiated bidirectional RPC. It carries one interactive shell session; the
  envelope's single `bytes frame` field is opaque at the gRPC layer and framed by the console
  protocol package (HELLO/DATA/RESIZE/ACK/CLOSE). Authenticated by the same bearer-token
  interceptor as every other RPC. Old agents never call it; old hubs return UNIMPLEMENTED.
- New `console.open` / `console.close` operations (`ConsoleOpenInput`/`Output`,
  `ConsoleCloseInput`/`Output` in `operations/console.proto`) plus the `ConsoleProfile` enum.
  `console.open` spawns the PTY and returns immediately; the session then rides `ConsoleStream`.

## 2026-11-03 — hub-proxied Nomad mTLS issuance (protocol_version 1, **breaking**)

- **Breaking:** `setup.ensureVaultSession` (`SetupEnsureVaultSessionInput`/`Output`) is removed.
  An old hub dispatching it to a new agent gets `UNKNOWN_OPERATION`; roll the hub and agent
  out together (new hub + old agent is safe — the old agent's local renewal timer continues).
  `setup.deliverNomadCerts` is the replacement.
- New `setup.deliverNomadCerts` operation (`SetupDeliverNomadCertsInput`/`SetupDeliverNomadCertsOutput`):
  four payload fields (`certificate`, `private_key`, `ca_chain`, `expires_at`), hub-issued Nomad mTLS
  material delivered as JSON over the existing `WorkRequest` envelope.
- `SetupDeliverZoneFactsInput` field 5 (`vault_addr`) is reserved; wire format stays four-field
  compatible in both directions (retired alongside the agent-side issuance path).

## 2026-10-28 — GPU validation through gpuval (protocol_version 1, **breaking**)

- New `benchmark.runGpuval` operation (`BenchmarkRunGpuvalInput`/
  `BenchmarkRunGpuvalOutput` in `operations/benchmark.proto`): the agent runs
  the pinned `gpuval-runner` image once and returns its `report.json`, checked
  against the `gpuval.report/v1` schema, as JSON-encoded `bytes`.
- **Breaking:** `benchmark.runBenchmarks` (gpu-burn + NCCL),
  `benchmark.runInferenceBenchmarks` and the `BenchmarkType` enum are removed;
  gpuval runs those tests now. A bridge that dispatches them to a new agent gets
  `UNKNOWN_OPERATION`, so roll the agent and the bridge out together.
- New `storage.prepareScratch` operation (`StoragePrepareScratchInput`/
  `StoragePrepareScratchOutput`, `StorageScratchDiskId` in
  `operations/storage.proto`): puts Docker's storage and `/models` on an
  allowlisted local NVMe disk labelled `brokkr-scr`.

## 2026-10-22 — setup.deliverNetworkConfig (protocol_version 1, additive)

- New operation `setup.deliverNetworkConfig`:
  `SetupDeliverNetworkConfigInput` carries the hub-rendered netplan YAML,
  the zone-peer `/etc/hosts` lines, and an `apply` flag (false = stage the
  render for the host-manager flip only; true = install to `/etc/netplan`
  gated by `netplan generate`). `SetupDeliverNetworkConfigOutput` reports
  `applied` plus an ordered per-step changed/unchanged report
  (`SetupNetworkConfigStep` / `SetupNetworkConfigStepStatusKind`).
- Zod counterpart registered in `@repo/bridge-agent-protocol`
  (`setup.deliverNetworkConfig`) with field-parity drift coverage.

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
  > > > > > > > origin/master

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

## 2026-10-01 — stack.runStep operation (protocol_version 1, additive)

- New operation `stack.runStep` (`operations/stack.proto`:
  `StackRunStepInput` / `StackRunStepOutput`): runs a hub-authored bash stack
  step in the mounted target root (`chroot`) or on the brokkr-live root
  (`live`). Agents answer `STACKS_DISABLED` unless `agent.yaml` sets
  `stacks.enabled: true`. No envelope or `AgentService` change.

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
