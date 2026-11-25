// @repo/stack-core — the framework-free stack reconcile engine. It performs no I/O of its own: every side effect
// goes through the ports in `core/ports` (Dispatcher, Logger, Clock),
// `core/persistence` (PersistenceStore), `core/identity` (CertAuthority), and
// the `InventoryClient` / `FleetAllocator` seams. Boss's NestJS stack module
// supplies the concrete adapters; a thin CLI (see `cli.ts`) supplies in-process
// ones for validate / reconcile-once.

export * from './core/index.js';

// In-process adapters that ship with the core (no external deps): the simulated
// dispatcher (runs the dispatch contract in-memory) and the real X.509 CA.
export { SimulatedDispatcher } from './dispatch/simulated.js';

// Inventory seam: the interface + the brokkr-API-backed client + fleet types.
// (The zone-controller-Redis "break-in" is intentionally NOT part of the engine
// — boss supplies a native org-scoped InventoryClient/FleetAllocator instead.)
export * from './inventory/client.js';
