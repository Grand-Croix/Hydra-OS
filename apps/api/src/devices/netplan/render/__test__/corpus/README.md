# Netplan corpus

Each fixture here is one device's `DeviceContext` and the exact netplan the renderer must produce from it in the
`live` and `deploy` phases. `../netplan.corpus.spec.ts` renders every fixture in both phases and compares the text
byte for byte, then checks that no fixture holds real data.

```bash
pnpm --filter api exec vitest run src/devices/netplan/render/__test__/netplan.corpus.spec.ts
```

24 fixtures are real devices, picked from a full render of production data. They were chosen so that every rule and
every `fix/netplan-parity` change in the coverage tables below has at least two fixtures, or one where only one device
exercises it. When captured, each one's render was checked against a reference render of the same device
(`--reference`). The 7 `synthetic-*` fixtures cover rules no real device exercises (see below).

## Fixture format

```jsonc
{
  "scenario": {
    "summary": "Server in a VPC zone (infiniband east-west); lifecycle PROVISIONED; ...",
    "features": { "live": { ... }, "deploy": { ... }, "rules": [ ... ] }, // the signature it was picked for
    "synthetic": "..." // only on hand-edited fixtures: what was changed
  },
  "context": { "device": { ... }, "ipam": { ... }, "tagAssignments": [ ... ], ... },
  "expected": { "live": ["network:", "  ethernets:", ...], "deploy": [ ... ] } // one entry per line
}
```

Dates are stored as `{ "$date": "<iso>" }` and come back as `Date` objects (`../corpus-fixture.ts`).

## How a fixture is made

`src/scripts/netplan-corpus-capture.ts` reads a database copy and never writes to it:

```bash
DATABASE_URL=postgresql://... pnpm --filter api exec tsx src/scripts/netplan-corpus-capture.ts \
  --spec picks.json [--reference <dir with <deviceId>/<phase>.yaml>] [--sources sources.json]
```

`picks.json` is `[{ "deviceId", "name", "summary", "features" }]`. For each device the tool:

1. builds the real context with `DeviceContextBuilder` and renders both phases. With `--reference`, the render must
   match the reference (as parsed YAML), or the device is refused;
2. **minimizes** the context: only the device, its interfaces and addresses, and the prefixes holding those addresses
   are kept, along with their gateways, VLANs, VRFs and roles, `l3-route` IPs on those prefixes, cabling and the tags
   the renderer reads. Serials, LLDP, hardware inventory, deployments and organization details are dropped, and so are
   org IPAM collections the renderer doesn't read. Both renders must stay byte-identical, or the device is refused;
3. **anonymizes** it, deterministically and order-preserving:
   - IPv4: each top-level block moves to a block of the same size, keeping host offsets, so containment, gateways and
     /31 pairs still line up. Public space moves into `100.64.0.0/10`; RFC 1918 space stays in its class. Aggregates
     wider than a /16 (a whole private class, `100.64.0.0/10`) stay put and the blocks inside them move within them.
     The addresses the renderer writes itself (`0.0.0.0/0`, `10.0.0.0/8`, `10.0.0.0/12 via 10.2.0.1`, `1.1.1.1`,
     `8.8.8.8`) and any block holding one are left alone;
   - MACs become `02:00:00:..`, UUIDs `00000000-0000-4000-8000-..` and IPv6 addresses `2001:db8::..`, each
     renumbered in sorted order;
   - device, zone, VRF and VLAN names become `device-1`, `zone-1`, `vrf-N`, `vlan-N`. Interface names, tag and
     prefix-role slugs and `bondParameters` are kept, because the rules depend on them;
4. **self-checks**: the fixture is written, read back the way the spec reads it, and rendered. The result must equal
   the anonymized real netplan (`render(anonymize(context)) == anonymize(render(context))`), and the leak guard must
   pass. A device that fails either check is refused, never written.

The same database gives byte-identical fixtures on every run (before Prettier, which lint-staged applies on commit). `--sources` records which device each fixture came from;
keep that file out of the repository.

## Synthetic fixtures

`src/scripts/netplan-corpus-synthesize.ts` builds the `synthetic-*` fixtures by editing a captured fixture's context
(the edit is in each fixture's `scenario.synthetic`) and recording the render. Their expected netplans come from the
renderer itself, not a reference, and were checked by hand against the rule. Rerun the script after recapturing a base fixture.

| Fixture                                          | Why it is synthetic                                                |
| ------------------------------------------------ | ------------------------------------------------------------------ |
| `synthetic-server-vpc-ib-secondary-prefix`       | No VPC server has a plain NIC on a non-primary prefix (+50 offset) |
| `synthetic-server-flat-lag-bond`                 | No device's bond comes from a LAG                                  |
| `synthetic-server-flat-dns-fallback`             | Every zone in use lists 1.1.1.1 / 8.8.8.8 as its resolvers         |
| `synthetic-server-flat-dns-zone-resolvers`       | Same: no zone has resolvers that differ from the fallback          |
| `synthetic-server-vpc-ib-deprovisioning-ns-bond` | No VPC server with a north-south bond is deprovisioning            |
| `synthetic-server-vpc-roce-ns-and-ew-tags`       | No RoCE interface carries both tags                                |
| `synthetic-server-vpc-roce-failed`               | No RoCE server is FAILED                                           |

## When a fixture fails

A renderer change that breaks a fixture changes the netplan for every device like it. If the change is intended,
recapture the fixture (or rerun the synthesize script) and review the diff of `expected`. If the renderer starts
reading a field that minimizing dropped, the fixture lacks that field: recapture it so the field is kept, and add the
field to the lists in `netplan-corpus-capture.core.ts` if needed.

## Names

`<role>-<zone>[-<east-west>][-tmpl-<template>]-<lifecycle>[-<features>]-NN`. `tmpl-` appears only when the device's
template isn't the usual one for its role and zone (`vlan-bond`: a FLAT device carrying VLANs; `vpc-variant`: a
second VPC template). Features: `bond` / `ns-bond` (a VPC north-south bond), `vlan`, `wildcard`, `l3route`,
`priority` (a gateway routing priority), `plus500` (a non-primary route), `dhcp-nics` (a zone controller with no address).
`server-flat-provisioned-hydraos-onboarded-01` was onboarded through Hydra OS and has no reference render; its expected
netplan was checked against the host's discovery data.

## Coverage: the runbook rules

Each rule in `docs/netplan-policy-runbook.md` ("Where behavior comes from") and the fixtures that exercise it. The
"zone's resolvers" row counts every fixture with resolvers, but only `synthetic-server-flat-dns-zone-resolvers` uses
resolvers different from the fallback.

| Area                  | Rule                                                                  | Fixtures                                                                                                                                                                 |
| --------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Addressing            | an IP resolves within its own VRF                                     | `bridge-flat-dhcp-nics-01`, `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-01` (+26 more)                                 |
| Addressing            | a gateway equal to the host gives no default route                    | `bridge-vpc-ib-04`, `bridge-vpc-roce-01`                                                                                                                                 |
| Interfaces            | NICs match by MAC                                                     | `bridge-flat-dhcp-nics-01`, `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-01` (+26 more)                                 |
| Interfaces            | an interface without a MAC is left out                                | `bridge-vpc-ib-04`, `server-flat-provisioned-bond-01`, `server-flat-provisioned-hydraos-onboarded-01` (+11 more)                                                          |
| Interfaces            | `wt0`, `ipmi` and BOND-type interfaces are skipped                    | `bridge-flat-dhcp-nics-01`, `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-01` (+28 more)                                 |
| Unaddressed NICs      | a VLAN parent gets `dhcp4: false`                                     | `bridge-flat-vlan-l3route-priority-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-02`, `server-flat-tmpl-vlan-bond-provisioned-vlan-01` (+1 more)               |
| Unaddressed NICs      | a zone controller's enabled NIC DHCPs as optional                     | `bridge-flat-dhcp-nics-01`, `bridge-flat-vlan-l3route-priority-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-02`                                               |
| Unaddressed NICs      | VPC: an enabled NIC with no address DHCPs at its MTU                  | `server-vpc-ib-inventory-01`                                                                                                                                             |
| Unaddressed NICs      | elsewhere: `dhcp4: false`, required when enabled and connected        | `server-flat-provisioned-07`, `synthetic-server-flat-lag-bond`                                                                                                           |
| Unaddressed NICs      | elsewhere: `dhcp4: false`, optional otherwise                         | `server-flat-provisioned-01`, `server-flat-provisioned-09`, `server-flat-provisioned-bond-01` (+4 more)                                                                  |
| Unaddressed NICs      | a RoCE east-west link left out gets no block                          | `server-vpc-roce-provisioned-ns-bond-01`, `server-vpc-roce-provisioned-ns-bond-04`, `synthetic-server-vpc-roce-failed` (+1 more)                                         |
| Unaddressed NICs      | FLAT server carrying VLANs: an unused NIC DHCPs as optional           | `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-01`, `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-02`                                                             |
| Unaddressed NICs      | FLAT server carrying VLANs: a disabled, uncabled NIC gets no block    | `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-01`, `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-02`, `server-flat-tmpl-vlan-bond-provisioned-vlan-01` (+1 more) |
| Unaddressed NICs      | FLAT server carrying VLANs: a VLAN parent is optional                 | `server-flat-tmpl-vlan-bond-provisioned-vlan-01`, `server-flat-tmpl-vlan-bond-provisioned-vlan-02`                                                                       |
| Nothing addressed     | a server gets the wildcard DHCP block                                 | `server-flat-inventory-wildcard-01`, `server-flat-inventory-wildcard-02`                                                                                                 |
| Nothing addressed     | a zone controller brings up each enabled NIC by MAC                   | `bridge-flat-dhcp-nics-01`                                                                                                                                               |
| VLANs                 | a tagged VLAN on a bond                                               | `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-01`, `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-02`          |
| VLANs                 | a tagged VLAN on a NIC                                                | `bridge-flat-vlan-l3route-priority-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-02`, `server-flat-tmpl-vlan-bond-provisioned-vlan-01` (+1 more)               |
| VLANs                 | `tagServers`/`tagBridges` false keeps the address on the parent       | `server-flat-provisioned-09`, `server-flat-provisioned-hydraos-onboarded-01`                                                                                              |
| Bonds                 | `north-south` tags pick the members                                   | `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-01`, `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-02`, `server-vpc-ib-provisioned-ns-bond-01` (+8 more)           |
| Bonds                 | LAG members                                                           | `synthetic-server-flat-lag-bond`                                                                                                                                         |
| Bonds                 | enabled, connected NICs of the anchor's type                          | `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `server-flat-provisioned-bond-01`                                                                                     |
| Bonds                 | one interface is never a bond                                         | `bridge-flat-vlan-l3route-priority-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-02`, `server-flat-tmpl-vlan-bond-provisioned-vlan-01` (+2 more)               |
| Bonds                 | the bond presents the MAC of the member holding its IP                | `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `server-vpc-ib-tmpl-vpc-variant-provisioned-ns-bond-06`                                                               |
| Bonds                 | a VLAN-carrying bond and its members get `dhcp4: false`               | `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-01`, `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-02`          |
| Metrics               | one counter from 100: a bond's default route first                    | `server-flat-provisioned-bond-01`, `server-vpc-ib-provisioned-ns-bond-01`, `server-vpc-ib-provisioned-ns-bond-06` (+4 more)                                              |
| Metrics               | NICs numbered in case-insensitive name order                          | `server-flat-provisioned-09`                                                                                                                                             |
| Metrics               | a gateway's routing priority overrides the counter                    | `bridge-flat-vlan-l3route-priority-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-02`, `server-flat-tmpl-vlan-bond-provisioned-vlan-01` (+1 more)               |
| Metrics               | a non-primary prefix adds 500                                         | `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-02`                        |
| Metrics               | a non-primary prefix adds 50 on VPC servers                           | `synthetic-server-vpc-ib-secondary-prefix`                                                                                                                               |
| Nameservers           | the zone's resolvers                                                  | `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-02` (+24 more)             |
| Nameservers           | 1.1.1.1 / 8.8.8.8 when the zone has none                              | `synthetic-server-flat-dns-fallback`                                                                                                                                     |
| VPC zones only        | discovery: the north-south IP holder stays down, the rest DHCP at MTU | `server-vpc-ib-provisioned-ns-bond-06`, `server-vpc-ib-provisioned-ns-bond-07`                                                                                           |
| VPC zones only        | a north-south bond routes at 50                                       | `server-vpc-ib-provisioned-ns-bond-01`, `server-vpc-ib-provisioned-ns-bond-06`, `server-vpc-ib-provisioned-ns-bond-07` (+5 more)                                         |
| VPC zones only        | a north-south bond routes at 300 while deprovisioning                 | `synthetic-server-vpc-ib-deprovisioning-ns-bond`                                                                                                                         |
| VPC zones only        | in-band interfaces get the `10.0.0.0/8` fallback                      | `server-vpc-ib-inventory-01`, `server-vpc-ib-provisioned-ns-bond-01`, `server-vpc-ib-provisioned-ns-bond-06` (+8 more)                                                   |
| RoCE                  | cabled `east-west` interfaces render their /31s                       | `server-vpc-roce-provisioned-ns-bond-01`, `synthetic-server-vpc-roce-ns-and-ew-tags`                                                                                     |
| RoCE                  | uncabled `east-west` interfaces are left out                          | `server-vpc-roce-provisioned-ns-bond-04`                                                                                                                                 |
| RoCE                  | `north-south` wins over `east-west`                                   | `synthetic-server-vpc-roce-ns-and-ew-tags`                                                                                                                               |
| RoCE                  | a FAILED server renders only DHCP on its in-band NIC                  | `synthetic-server-vpc-roce-failed`                                                                                                                                       |
| Zone controllers only | one netplan for every phase                                           | `bridge-flat-dhcp-nics-01`, `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-01` (+3 more)                                  |
| Zone controllers only | non-primary default routes add 500                                    | `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-02`                        |
| Zone controllers only | `l3-route` IPs become routes at metric 200                            | `bridge-flat-vlan-l3route-priority-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-02`                                                                           |
| Zone controllers only | `bridge-primary` carries `10.0.0.0/12 via 10.2.0.1`                   | `bridge-vpc-ib-04`, `bridge-vpc-roce-01`                                                                                                                                 |
| IPv6                  | IPv6 addresses are ignored                                            | `bridge-vpc-ib-04`, `server-flat-provisioned-09`                                                                                                                         |

## Coverage: the `fix/netplan-parity` changes

| Change on `fix/netplan-parity`                                                     | Fixtures                                                                                                                                                        |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| VLAN parents keep `dhcp4: false`                                                   | `bridge-flat-vlan-l3route-priority-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-02`, `server-flat-tmpl-vlan-bond-provisioned-vlan-01` (+1 more)      |
| VLAN-carrying bonds keep `dhcp4: false`                                            | `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-01`, `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-02` |
| Members of a VLAN-carrying bond get `dhcp4: false`                                 | `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-01`, `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-02` |
| A bond's default route takes the counter before the NICs'                          | `server-flat-provisioned-bond-01`, `server-vpc-ib-provisioned-ns-bond-01`, `server-vpc-ib-provisioned-ns-bond-06` (+4 more)                                     |
| VPC live OS: every north-south uplink without an IP DHCPs at its MTU               | `server-vpc-ib-provisioned-ns-bond-06`, `server-vpc-ib-provisioned-ns-bond-07`                                                                                  |
| A bond presents the MAC of the member holding its IP                               | `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `server-vpc-ib-tmpl-vpc-variant-provisioned-ns-bond-06`                                                      |
| Unreferenced NICs, VPC: an enabled one DHCPs at its MTU                            | `server-vpc-ib-inventory-01`                                                                                                                                    |
| Unreferenced NICs elsewhere: `dhcp4: false`, optional unless enabled and connected | `server-flat-provisioned-01`, `server-flat-provisioned-07`, `server-flat-provisioned-09` (+2 more)                                                              |
| FLAT servers carrying VLANs: an unused NIC DHCPs as optional                       | `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-01`, `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-02`                                                    |
| FLAT servers carrying VLANs: a VLAN parent is optional                             | `server-flat-tmpl-vlan-bond-provisioned-vlan-01`, `server-flat-tmpl-vlan-bond-provisioned-vlan-02`                                                              |
| Non-primary default routes rank 500 behind                                         | `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-01`, `bridge-flat-vlan-l3route-priority-plus500-02`               |
| ... and 50 behind on VPC servers                                                   | `synthetic-server-vpc-ib-secondary-prefix`                                                                                                                      |
| A zone controller with no address brings up each enabled NIC by MAC                | `bridge-flat-dhcp-nics-01`                                                                                                                                      |
| NIC default routes are numbered in case-insensitive name order                     | `server-flat-provisioned-09`                                                                                                                                    |

## Fixtures

| Fixture                                                 | Scenario                                                                                                                                                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bridge-flat-dhcp-nics-01`                              | Zone controller in a FLAT zone; template bridge                                                                                                         |
| `bridge-flat-tmpl-vlan-bond-bond-vlan-plus500-01`       | Zone controller in a FLAT zone; template vlan-bond; bonds 2-members+addressed+carries-vlan+mac; VLANs on-bond-addressed                                 |
| `bridge-flat-vlan-l3route-priority-plus500-01`          | Zone controller in a FLAT zone; template bridge; VLANs on-nic-addressed                                                                                 |
| `bridge-flat-vlan-l3route-priority-plus500-02`          | Zone controller in a FLAT zone; template bridge; VLANs on-nic-addressed                                                                                 |
| `bridge-vpc-ib-04`                                      | Zone controller in a VPC zone (infiniband east-west); template bridge-sans-vrf                                                                          |
| `bridge-vpc-roce-01`                                    | Zone controller in a VPC zone (ROCE east-west); template bridge-sans-vrf                                                                                |
| `server-flat-inventory-wildcard-01`                     | Server in a FLAT zone; lifecycle INVENTORY; template flat                                                                                               |
| `server-flat-inventory-wildcard-02`                     | Server in a FLAT zone; lifecycle INVENTORY; template flat                                                                                               |
| `server-flat-provisioned-01`                            | Server in a FLAT zone; lifecycle PROVISIONED; template flat                                                                                             |
| `server-flat-provisioned-07`                            | Server in a FLAT zone; lifecycle PROVISIONED; template flat                                                                                             |
| `server-flat-provisioned-09`                            | Server in a FLAT zone; lifecycle PROVISIONED; template flat                                                                                             |
| `server-flat-provisioned-bond-01`                       | Server in a FLAT zone; lifecycle PROVISIONED; template flat; bonds 2-members+addressed+mac                                                              |
| `server-flat-provisioned-hydraos-onboarded-01`           | Server in a FLAT zone; lifecycle PROVISIONED; no template; onboarded through Hydra OS. Its expected netplan was checked against the host's discovery data |
| `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-01`   | Server in a FLAT zone; lifecycle PROVISIONED; template vlan-bond; bonds 2-members+unaddressed+carries-vlan+mac; VLANs on-bond-addressed                 |
| `server-flat-tmpl-vlan-bond-provisioned-bond-vlan-02`   | Server in a FLAT zone; lifecycle PROVISIONED; template vlan-bond; bonds 2-members+unaddressed+carries-vlan+mac; VLANs on-bond-addressed                 |
| `server-flat-tmpl-vlan-bond-provisioned-vlan-01`        | Server in a FLAT zone; lifecycle PROVISIONED; template vlan-bond; VLANs on-nic-addressed                                                                |
| `server-flat-tmpl-vlan-bond-provisioned-vlan-02`        | Server in a FLAT zone; lifecycle PROVISIONED; template vlan-bond; VLANs on-nic-addressed                                                                |
| `server-vpc-ib-inventory-01`                            | Server in a VPC zone (infiniband east-west); lifecycle INVENTORY; template vpc                                                                          |
| `server-vpc-ib-provisioned-ns-bond-01`                  | Server in a VPC zone (infiniband east-west); lifecycle PROVISIONED; template vpc; bonds 2-members+addressed+mac                                         |
| `server-vpc-ib-provisioned-ns-bond-06`                  | Server in a VPC zone (infiniband east-west); lifecycle PROVISIONED; template vpc; bonds 3+-members+addressed+mac                                        |
| `server-vpc-ib-provisioned-ns-bond-07`                  | Server in a VPC zone (infiniband east-west); lifecycle PROVISIONED; template vpc; bonds 2-members+addressed+mac                                         |
| `server-vpc-ib-tmpl-vpc-variant-provisioned-ns-bond-06` | Server in a VPC zone (infiniband east-west); lifecycle PROVISIONED; template vpc-variant; bonds 2-members+addressed+mac                                 |
| `server-vpc-roce-provisioned-ns-bond-01`                | Server in a VPC zone (ROCE east-west); lifecycle PROVISIONED; template vpc-roce; bonds 2-members+addressed+mac                                          |
| `server-vpc-roce-provisioned-ns-bond-04`                | Server in a VPC zone (ROCE east-west); lifecycle PROVISIONED; template vpc-roce; bonds 2-members+addressed+mac                                          |
| `synthetic-server-flat-dns-fallback`                    | FLAT server in a zone with no upstream resolvers: nameservers fall back to 1.1.1.1 / 8.8.8.8                                                            |
| `synthetic-server-flat-dns-zone-resolvers`              | FLAT server in a zone with its own upstream resolvers: nameservers are the zone's                                                                       |
| `synthetic-server-flat-lag-bond`                        | FLAT server whose bond members come from a LAG rather than from matching NIC type                                                                       |
| `synthetic-server-vpc-ib-deprovisioning-ns-bond`        | VPC server being deprovisioned: the north-south bond routes at 300 and the in-band NIC loses its metric                                                 |
| `synthetic-server-vpc-ib-secondary-prefix`              | VPC server with a plain NIC addressed on a prefix with no role: its default route sits 50 behind the counter                                            |
| `synthetic-server-vpc-roce-failed`                      | FAILED RoCE server: the deploy netplan is only DHCP on the in-band NIC                                                                                  |
| `synthetic-server-vpc-roce-ns-and-ew-tags`              | RoCE server whose north-south NICs also carry the east-west tag: north-south wins, the bond is unchanged                                                |
