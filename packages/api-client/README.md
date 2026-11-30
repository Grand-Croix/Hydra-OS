# @repo/api-client

The ts-rest contract shared by `apps/api` and every frontend. One Zod schema per resource under
`src/schemas/<domain>.ts`, one router per domain under `src/contract/<domain>.ts`, spread into a group router in
`src/contract/index.ts` that is composed into the exported `contract`. The root `README.md` ("Adding an endpoint") has the
step list; this file holds the schema conventions.

## Descriptions

Every route has `summary` and `description`; every Zod field calls `.describe()` with a concise purpose.

## Summary schemas (nested FKs)

A read schema never exposes a foreign key as a bare UUID only. Next to `xId` it nests
`x: XSummarySchema.nullable()` for every FK the UI shows, so list pages render link chips instead of
UUID columns. All summaries live in `src/schemas/summaries.ts` (one import point, no cycles between
domain files, and the IPAM ones cannot sit in `ipam.ts` while that file is frozen).

- Default shape: `{ id, name }`, e.g. `ZoneSummarySchema`, `DeviceSummarySchema`.
- `RackSummarySchema`: `{ id, name, zone: ZoneSummarySchema }`.
- Models without a `name` column use their natural identifier: `IpAddressSummarySchema`
  `{ id, address }`, `CableSummarySchema` `{ id, label | null }`, `PrefixSummarySchema` `{ id, prefix }`,
  `CircuitSummarySchema` `{ id, cid }`, `AsnSummarySchema` `{ id, asn }`, `DeviceModelSummarySchema`
  `{ id, model }`.
- `TagSummarySchema`: `{ id, name, slug?: string | null, color | null }`, so chips render the tag color without a second fetch.
- Every summary is `.strict()`: a service that leaks extra columns fails parsing.

Services fill summaries through the Prisma `select` of the parent query, never with a second query per
row. `apps/api/src/common/summary-select.ts` exports the repeated shapes (`nameSummarySelect`,
`rackSummarySelect`).

Reference read schema: `GatewaySchema` in `src/schemas/gateways.ts` (`vrf: …SummarySchema.nullable()`
beside `vrfId`).

## Lists

List endpoints return `createPaginatedResponseSchema(ItemSchema)` from `src/schemas/pagination.ts`
(`{ data, meta }`), never a bare `z.array`.

## Exports

`src/index.ts` has one explicit named-export block per schema file: schemas first, then `type` entries,
alphabetical. Add new names to the matching block; there is no `export *`.

## Tests

Vitest, `src/**/*.test.ts`. Every new read shape gets a spec under `src/schemas/__test__/` asserting
the accepted shape and the rejected variants (`safeParse(...).success`).
