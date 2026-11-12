import { isRuntimeStacksEnabled } from './runtime-config';

export function isLocalSimulationEnabled(): boolean {
  return import.meta.env.VITE_LOCAL_SIMULATION_ENABLED === 'true';
}

// VITE_STACKS_ENABLED is a dev-server override only: `vite dev` doesn't serve env-config.js.
export function isStacksEnabled(): boolean {
  return import.meta.env.VITE_STACKS_ENABLED === 'true' || isRuntimeStacksEnabled();
}
