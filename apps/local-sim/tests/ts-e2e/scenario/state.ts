import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

import { getErrorMessage } from '@repo/utils';

export const ScenarioStateSchema = z.object({
  deviceId: z.string().nullable(),
  dataIp: z.string().nullable(),
  scratch: z.record(z.unknown()),
  outputs: z.record(z.record(z.unknown())),
  failed: z.boolean(),
});
export type ScenarioState = z.infer<typeof ScenarioStateSchema>;

export const freshState = (): ScenarioState => ({
  deviceId: null,
  dataIp: null,
  scratch: {},
  outputs: {},
  failed: false,
});

export function statePath(env: NodeJS.ProcessEnv, runId: string): string {
  // no later child continues a run without SIM_SCENARIO_STATE, so it never inherits a previous run's file
  return env.SIM_SCENARIO_STATE ?? join(mkdtempSync(join(tmpdir(), `scenario-${runId}-`)), 'state.json');
}

export function readState(path: string, warn: (message: string) => void = console.warn): ScenarioState {
  if (!existsSync(path)) return freshState();
  try {
    return ScenarioStateSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch (error) {
    warn(`scenario state ${path} is unreadable, starting from fresh state: ${getErrorMessage(error)}`);
    return freshState();
  }
}

export function writeState(path: string, state: ScenarioState): void {
  const tmp = `${path}.tmp`;
  rmSync(tmp, { force: true });
  writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
  renameSync(tmp, path);
}
