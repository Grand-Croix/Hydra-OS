# Discovery Collector Fixtures

Per-collector fixtures used by handler spec tests. Structure:

```
__fixtures__/
  <collector_name>/
    happy.json                  # common-case sample
    <case>.json                 # extra case, where a collector needs one
```

Sourced from real prod discovery data pulled via the S3 bucket, see
`.discovery-samples/data/<collector>/<deviceId>.json`. **Never** commit raw
prod fixtures without scrubbing IPs, serials, and BMC credentials first.

## Scrubbing

Before committing:

- IPv4/IPv6 addresses → `10.0.0.1` / `fd00::1`
- Serial numbers → `SERIAL-XXXX`
- BMC IP + MAC → `10.0.0.2` / `02:00:00:00:00:01`
- Any `.uuid` field → regenerate with `uuidgen`
- SMBIOS asset tags stay as-is (usually OEM placeholders anyway)

## Cases

Every collector has a `happy.json`. Four carry an extra case:
`nvidia/empty.json`, `serial_ports/empty-sol.json`, `lldp/single.json` and
`ghw_net/speeds.json`.
