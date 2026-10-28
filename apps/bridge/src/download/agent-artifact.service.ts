import type { Stats } from 'node:fs';
import { stat } from 'node:fs/promises';

import { Injectable } from '@nestjs/common';

import { buildAgentBundleConfig } from '../brokkr-live/agent-unit-render-startup.service.js';
import { sha256OfFile } from '../common/sha256.js';

export class AgentArtifactError extends Error {}

// Only ENOENT means "absent"; EACCES/EIO/etc must surface, not masquerade as a 404.
async function statIfExists(filePath: string): Promise<Stats | null> {
  try {
    return await stat(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export interface AgentArtifactInfo {
  present: boolean;
  sizeBytes: number;
  sha256: string | null;
}

// Serves the agent bundle baked into this image by the `agent-build` Docker stage, so the
// bridge-host installer can download it locally and verify it against the mint-response pin.
@Injectable()
export class AgentArtifactService {
  // Digest memo keyed on identity: the inventory route is unauthenticated, so re-hashing
  // the full bundle per request would be a free CPU/IO lever.
  private digestCache: { key: string; sha256: string } | null = null;

  private get bundlePath(): string {
    return buildAgentBundleConfig().bundlePath;
  }

  async assertBundlePresent(): Promise<{ filePath: string; sizeBytes: number }> {
    const filePath = this.bundlePath;
    const fileStat = await statIfExists(filePath);
    if (!fileStat?.isFile()) {
      throw new AgentArtifactError('agent bundle not found');
    }
    return { filePath, sizeBytes: fileStat.size };
  }

  async bundleInfo(): Promise<AgentArtifactInfo> {
    const filePath = this.bundlePath;
    const fileStat = await statIfExists(filePath);
    if (!fileStat?.isFile()) {
      return { present: false, sizeBytes: 0, sha256: null };
    }

    const cacheKey = `${filePath}:${fileStat.mtimeMs}:${fileStat.size}`;
    if (this.digestCache?.key !== cacheKey) {
      this.digestCache = { key: cacheKey, sha256: await sha256OfFile(filePath) };
    }
    return { present: true, sizeBytes: fileStat.size, sha256: this.digestCache.sha256 };
  }
}
