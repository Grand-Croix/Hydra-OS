// Proves the suite starts with every state path of the lab under the temp dir, with no stub of its own.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { labStateDir, userScenarioLibraryDir } from '../common/lab-state';
import { underTemp } from '../common/under-temp';
import { closeDb, getDb } from '../db/db';
import { DERIVED_VARS, SANDBOX_VARS } from './sandbox-vars';

describe('hermetic state of the test process', () => {
  it.each(Object.keys(SANDBOX_VARS))('starts with %s under the temp dir', (name) => {
    expect(underTemp(process.env[name] ?? '')).toBe(true);
  });

  it.each(DERIVED_VARS)('starts with %s unset', (name) => {
    expect(process.env[name]).toBeUndefined();
  });

  it('resolves the state, home and scenario library paths under the temp dir', () => {
    expect(underTemp(labStateDir())).toBe(true);
    expect(underTemp(homedir())).toBe(true);
    expect(underTemp(userScenarioLibraryDir())).toBe(true);
  });

  it('opens the database under the temp dir', () => {
    try {
      expect(underTemp(getDb().name)).toBe(true);
      expect(getDb().name).toBe(join(labStateDir(), 'lab', 'test-tracking.db'));
    } finally {
      closeDb();
    }
  });
});
