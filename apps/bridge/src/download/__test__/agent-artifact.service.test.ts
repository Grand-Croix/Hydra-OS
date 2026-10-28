import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AgentArtifactError, AgentArtifactService } from '../agent-artifact.service.js';

describe('AgentArtifactService stat error handling', () => {
  let tmpDir: string;
  let previousBundleEnv: string | undefined;

  beforeAll(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), 'agent-artifact-stat-'));
    previousBundleEnv = process.env.AGENT_BUNDLE_PATH;
  });

  afterAll(async () => {
    await chmod(join(tmpDir, 'locked'), 0o755).catch(() => undefined);
    await rm(tmpDir, { recursive: true, force: true });
    if (previousBundleEnv === undefined) {
      delete process.env.AGENT_BUNDLE_PATH;
    } else {
      process.env.AGENT_BUNDLE_PATH = previousBundleEnv;
    }
  });

  it('treats ENOENT as absent: 404 semantics and present=false', async () => {
    process.env.AGENT_BUNDLE_PATH = join(tmpDir, 'nope', 'main.js');
    const service = new AgentArtifactService();
    await expect(service.assertBundlePresent()).rejects.toBeInstanceOf(AgentArtifactError);
    await expect(service.bundleInfo()).resolves.toEqual({ present: false, sizeBytes: 0, sha256: null });
  });

  // Root bypasses directory permissions, so the EACCES setup cannot fail there.
  it.skipIf(process.getuid?.() === 0)('propagates EACCES instead of reporting the bundle absent', async () => {
    const lockedDir = join(tmpDir, 'locked');
    const bundlePath = join(lockedDir, 'main.js');
    await mkdir(lockedDir);
    await writeFile(bundlePath, 'bundle');
    await chmod(lockedDir, 0o000);

    process.env.AGENT_BUNDLE_PATH = bundlePath;
    const service = new AgentArtifactService();
    await expect(service.assertBundlePresent()).rejects.toMatchObject({ code: 'EACCES' });
    await expect(service.bundleInfo()).rejects.toMatchObject({ code: 'EACCES' });
  });
});
