# @repo/stack-core

The framework-free stack reconcile engine. It performs **no I/O of its own** —
every side effect goes through a port:

- `Dispatcher` / `Logger` / `Clock` (`core/ports`)
- `PersistenceStore` (`core/persistence`) — desired state + CA hierarchy
- `CertAuthority` (`core/identity`) — root + per-stack sub-CA
- `InventoryClient` / `FleetAllocator` — the fleet seam

Boss's NestJS stack module (`apps/api/src/stack`) supplies the concrete adapters
(Prisma store, org-device allocator, dispatcher). This package also ships
an in-process `SimulatedDispatcher` with no external deps and a thin CLI for
CI/authoring:

```bash
pnpm --filter @repo/stack-core validate  <file-or-dir>...   # structure + semantics
pnpm --filter @repo/stack-core reconcile <file-or-dir>...   # admit + reconcile once (sim)
pnpm --filter @repo/stack-core test                          # node:test suite (51 tests)
```

**Consumed as a compiled CommonJS library**: the `types`, `require` and `import`
conditions all point at `dist` (`index.d.ts` / `index.js`), unlike most boss
packages which export `src`. The engine predates `noUncheckedIndexedAccess`, so
we relax that one flag here and let consumers use the built declarations (see `tsconfig.json`).
Turbo's `typecheck`/`test` tasks depend on `^build`, so `dist` is always present first.

The standalone HTTP server, SQLite store, and the zone-controller-Redis inventory
"break-in" were intentionally **not** brought over.
