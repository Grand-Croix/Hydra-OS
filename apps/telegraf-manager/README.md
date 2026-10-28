# telegraf-manager

The Brokkr **telegraf manager** — the vendor-knowledge plane of the monitoring stack, extracted from
`apps/bridge` so device profiling and Telegraf config generation can be versioned and deployed
independently of `bridge-api`.

One telegraf-manager runs per bridge, co-located. It:

- receives its bridge's owned device set via push (`PUT /api/targets`, from the bridge's publisher),
- profiles each device and renders the Telegraf `owned.conf`,
- reaches hardware **only** through the bridge's `device_id`-keyed OOB proxy
  (`/api/monitoring/{redfish,ipmi,snmp}`), so decrypted BMC credentials never leave `bridge-api`.

See `docs/monitoring-profiler-sidecar.md` for the full design, the Option-B transport boundary, and
the strangler migration. Tracked under beads epic `hydra-zlt`.

> Status: scaffold. The health endpoint and config are wired; the profiler, renderer, and scrape
> endpoints land in later steps of the epic (`hydra-zlt.3`/`.4`).

## Run

```bash
pnpm --filter telegraf-manager dev        # watch mode
pnpm --filter telegraf-manager build      # -> dist/
pnpm --filter telegraf-manager start:prod # NODE_ENV=production node dist/main
```

## Config (env)

| Env                                      | Default                        | Purpose                                                                       |
| ---------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------- |
| `PORT`                                   | `8090`                         | HTTP listen port (Telegraf scrapes this once the flip in `hydra-zlt.5` lands) |
| `HOST`                                   | `127.0.0.1`                    | Listen host (loopback; co-located with the bridge)                            |
| `BRIDGE_API_URL`                         | `http://127.0.0.1:8080`        | Loopback bridge-api for inventory + OOB proxy                                 |
| `TELEGRAF_OWNED_CONF_PATH`               | `/local/telegraf.d/owned.conf` | Rendered Telegraf config output path                                          |
| `TELEGRAF_MANAGER_POLL_INTERVAL_SECONDS` | `10`                           | Inventory poll cadence                                                        |
