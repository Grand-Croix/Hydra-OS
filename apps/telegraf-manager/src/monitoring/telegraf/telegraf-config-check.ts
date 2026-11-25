import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

import { logWarning } from '../../logger';

const APP_CLASS_NAME = 'telegraf-config-check';
const CHECK_TIMEOUT_MS = 10_000;
const INCONCLUSIVE = Symbol('inconclusive');

// telegraf refuses a whole config over one unknown option or wrong type and exits when a reload fails, so
// the addendum is loaded by the same binary before it is appended to owned.conf
@Injectable()
export class TelegrafConfigCheck {
  private readonly bin = process.env.TELEGRAF_BIN ?? 'telegraf';
  // the zone config rides every snapshot, so an addendum telegraf has judged is not checked again, and
  // snapshots that arrive while it is being judged share the one run
  private last: { toml: string; outcome: Promise<string | null | typeof INCONCLUSIVE> } | null = null;
  private warnedUnavailable = false;

  /** Why telegraf refuses this config, or null when it loads or the check itself could not run. */
  async check(toml: string): Promise<string | null> {
    const entry = this.last?.toml === toml ? this.last : { toml, outcome: this.run(toml) };
    this.last = entry;
    const outcome = await entry.outcome;
    if (outcome !== INCONCLUSIVE) return outcome;
    // a run that could not judge (timeout, no binary) is not a verdict, so the next snapshot tries again
    if (this.last === entry) this.last = null;
    return null;
  }

  private async run(toml: string): Promise<string | null | typeof INCONCLUSIVE> {
    let dir: string | null = null;
    try {
      dir = await mkdtemp(join(tmpdir(), 'telegraf-addendum-'));
      const file = join(dir, 'addendum.conf');
      // an addendum can carry inline scrape credentials
      await writeFile(file, toml, { mode: 0o600 });
      const result = await new Promise<{ code: number | string | null; stderr: string }>((resolve) => {
        execFile(
          this.bin,
          ['config', 'check', '--config', file],
          { encoding: 'utf8', timeout: CHECK_TIMEOUT_MS },
          (error, _stdout, stderr) => resolve({ code: error === null ? 0 : (error.code ?? null), stderr }),
        );
      });
      if (result.code === 0) return null;
      // a string code (ENOENT) or none (killed by the timeout) means telegraf never judged the config
      if (typeof result.code !== 'number') {
        this.warnUnavailable(result.code ?? 'timed out');
        return INCONCLUSIVE;
      }
      const line = result.stderr.split('\n').find((entry) => entry.includes('E!')) ?? result.stderr.trim();
      return line.replace(/^.*E!\s*/, '').replaceAll(file, 'addendum') || `telegraf exited ${result.code}`;
    } catch (error) {
      this.warnUnavailable(error instanceof Error ? error.message : String(error));
      return INCONCLUSIVE;
    } finally {
      if (dir !== null) await rm(dir, { recursive: true, force: true });
    }
  }

  private warnUnavailable(reason: string): void {
    if (this.warnedUnavailable) return;
    this.warnedUnavailable = true;
    logWarning(`telegraf config check unavailable, addenda are accepted on the validator alone: ${reason}`, {
      appClassName: APP_CLASS_NAME,
    });
  }
}
