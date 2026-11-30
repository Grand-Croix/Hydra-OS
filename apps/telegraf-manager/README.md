# telegraf-manager

The Hydra OS **telegraf manager** — the vendor-knowledge plane of the monitoring stack, extracted from
`apps/zctrl` so device profiling and Telegraf config generation can be versioned and deployed
independently of the zone controller task `bridge-api`, which must be new enough to serve
`/api/monitoring/bmc/credentials`.

One telegraf-manager runs per zone controller, co-located. It:

- receives its zone controller's owned device set via push (`PUT /api/targets`, from its publisher),
- profiles each device and renders the Telegraf `owned.conf`,
- reads Redfish directly from each BMC, with credentials fetched from the zone controller
  (`/api/monitoring/bmc/credentials`, loopback only) and held in memory,
- runs `ipmitool` against each BMC itself with the same credentials,
- applies the zone telemetry settings the zone controller forwards (see below).

See `docs/architecture/telegraf-manager.md` for the full design, the Option-B transport boundary,
and the strangler migration. Tracked under beads epics `hydra-zlt` and `hydra-njzc`.

## Zone telemetry settings

Operators edit per-zone settings on the zone's **Telemetry** tab in the web UI. The hub stores them
as `ZoneMonitoring` rows and publishes them to the `{zoneId}:config:telegraf` Redis atom. Each
zone controller reads the atom at startup and whenever the hub announces a change, then sends it to the
manager as `zone_config` in the `PUT /api/targets` snapshot. The manager applies:

- collection intervals per group (`icmp`, `chassis_status`, `sensors`, `health`, `inventory`,
  `pdu_snmp`, `cdu`), the scrape and SNMP timeouts, and the ping count. A null setting keeps the env value
  or the built-in default.
- paused devices: a device with monitoring paused is left out of `owned.conf`.
- the addendum: operator TOML with `[[inputs.*]]` tables, appended to `owned.conf` under a
  `zone addendum` header. Only `snmp`, `http`, `prometheus`, `ping` and `net_response` are allowed.
  Every input is tagged `origin=addendum`. The manager validates the addendum again against its
  own host addresses and drops it if it fails, logging the reasons.

A change reaches telegraf after the writer's 30s debounce. Telegraf reloads `owned.conf` itself.

PDUs and switches with an SNMP v3 secret arrive with `snmp_v3` (`user`, `auth_protocol`,
`priv_protocol`) in the target snapshot, and ones with a v2c secret with `snmp_community`, which is
rendered inline because telegraf takes no secret reference for a community. So `owned.conf` is
mode 0640, and a manager running as root gives its group to gid 999, the group the official telegraf
image drops to. Switches also carry
`switch_nos` (`cumulus`, `nvos`, `sonic`), which selects the switch profile; a switch without SNMP
credentials or a known os renders only ICMP. The manager fetches their passphrases from the zone controller's loopback
`POST /api/monitoring/snmp/credentials` and serves them at `GET /api/telegraf/secrets` (loopback only)
for the `[[secretstores.http]]` it renders into `owned.conf`, which holds only `@{brokkr:…}`
references. A v3 device renders no SNMP input until its passphrases are fetched, because telegraf
refuses the whole config over a missing secret. A rotation changes the `snmp secrets revision`
line, so the rewrite makes telegraf reload and re-read the store.

`GET /api/monitoring/device/states` returns the collect-time tier of each monitored server, CDU, PDU and switch
(the zone controller's tier, which includes its PDU SNMP probe, floored by the manager's own direct-redfish outcomes). The zone controller reads it after
every snapshot and writes `device:{id}:monitoring-state` for the hub's zone Telemetry tab.

## Run

```bash
pnpm --filter telegraf-manager dev        # watch mode
pnpm --filter telegraf-manager build      # -> dist/
pnpm --filter telegraf-manager start:prod # NODE_ENV=production node dist/main
```

## Config (env)

| Env                                      | Default                        | Purpose                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                                   | `8090`                         | HTTP listen port (Telegraf scrapes this once its scrape target moves here)                                                                                                                                                                                                                                                         |
| `HOST`                                   | `127.0.0.1`                    | Listen host (loopback; co-located with the zone controller)                                                                                                                                                                                                                                                                        |
| `BRIDGE_API_URL`                         | `http://127.0.0.1:8080`        | Loopback zone controller (`bridge-api`) for inventory and BMC credentials                                                                                                                                                                                                                                                          |
| `BRIDGE_CREDENTIALS_TOKEN`               | unset                          | Shared secret the zone controller requires on its credential routes; the deploy writes it once to the job variable `nomad/jobs/<job id>`; the zone controller, manager and telegraf tasks read it there. The manager also requires it on `GET /api/telegraf/secrets`, which Telegraf's secret store sends from its own environment |
| `REDFISH_TLS_VERIFY`                     | `false`                        | Verify BMC certificates on direct Redfish calls; set the same value as the zone controller, `true` only for a CA-trusted BMC fleet                                                                                                                                                                                                 |
| `TELEGRAF_OWNED_CONF_PATH`               | `/local/telegraf.d/owned.conf` | Rendered Telegraf config output path                                                                                                                                                                                                                                                                                               |
| `TELEGRAF_BIN`                           | `telegraf`                     | Telegraf binary that loads a zone addendum (`telegraf config check`) before it is appended to `owned.conf`; the image ships one. Without it an addendum is accepted on the validator alone                                                                                                                                         |
| `TELEGRAF_CONF_GID`                      | `999`                          | Group given read access to `owned.conf` when the manager runs as root; set it to the telegraf image's group                                                                                                                                                                                                                        |
| `TELEGRAF_MANAGER_POLL_INTERVAL_SECONDS` | `10`                           | How often the writer checks whether `owned.conf` needs a re-render                                                                                                                                                                                                                                                                 |
| `TELEGRAF_INTERVAL_<GROUP>`              | built-in per group             | Base collection interval in seconds per group; a zone setting overrides it                                                                                                                                                                                                                                                         |
| `TELEGRAF_SCRAPE_TIMEOUT`                | `90s`                          | Device-sensor scrape timeout; a zone setting overrides it                                                                                                                                                                                                                                                                          |
| `TELEGRAF_HTTP_TIMEOUT`                  | `10s`                          | PDU SNMP timeout; a zone setting overrides it                                                                                                                                                                                                                                                                                      |
