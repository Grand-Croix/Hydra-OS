import { Logger } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

import { getErrorMessage } from '@repo/utils';
import type { RestartJob, RestartLauncherKind } from './restart-marker';

export const RESTART_LAUNCHER = Symbol('RESTART_LAUNCHER');

export interface RestartLaunch {
  launcher: RestartLauncherKind;
  pid: number | null;
}

/** Starts devenv/scripts/stack-restart-runner.sh where the stack it recreates is not its ancestor:
 *  `devenv processes down` kills every descendant of a supervised process, its own session or not. */
export interface RestartLauncher {
  launch(job: RestartJob): Promise<RestartLaunch>;
}

export const NULL_RESTART_LAUNCHER: RestartLauncher = {
  launch: () => Promise.resolve({ launcher: 'fork', pid: null }),
};

/** Tried in order: one the host lacks, or whose launch fails, falls through to the next. */
export const RESTART_LAUNCH_ORDER: readonly RestartLauncherKind[] = ['launchctl', 'systemd-run', 'fork'];

const restartUnitLabel = (slot: number): string => `hydraos-stack-restart-${slot}`;

export interface LaunchResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface LaunchHost {
  platform: NodeJS.Platform;
  onPath(bin: string): string | null;
  exec(cmd: string, args: string[], opts?: { cwd?: string; detached?: boolean }): Promise<LaunchResult>;
}

interface LauncherBranch {
  /** null when this host can run it, else why not. */
  unavailable(host: LaunchHost): string | null;
  start(host: LaunchHost, job: RestartJob, runner: string): Promise<number | null>;
}

function binOrThrow(host: LaunchHost, bin: string): string {
  const path = host.onPath(bin);
  if (!path) throw new Error(`${bin} is not on PATH`);
  return path;
}

function expectExit0(what: string, result: LaunchResult): void {
  if (result.code !== 0) throw new Error(`${what} exited ${result.code ?? 'by signal'}: ${result.stderr.trim()}`);
}

const BRANCHES: Record<RestartLauncherKind, LauncherBranch> = {
  launchctl: {
    unavailable: (host) =>
      host.platform !== 'darwin' ? 'not darwin' : host.onPath('launchctl') ? null : 'launchctl is not on PATH',
    async start(host, job, runner) {
      const launchctl = binOrThrow(host, 'launchctl');
      const label = restartUnitLabel(job.slot);
      // a finished job keeps its label until removed, and submit refuses a label that is taken
      await host.exec(launchctl, ['remove', label]);
      expectExit0(
        'launchctl submit',
        await host.exec(launchctl, [
          'submit',
          '-l',
          label,
          '-o',
          job.logPath,
          '-e',
          job.logPath,
          '--',
          runner,
          job.path,
          'launchctl',
          label,
        ]),
      );
      return null;
    },
  },
  'systemd-run': {
    unavailable: (host) =>
      host.platform !== 'linux' ? 'not linux' : host.onPath('systemd-run') ? null : 'systemd-run is not on PATH',
    async start(host, job, runner) {
      const systemdRun = binOrThrow(host, 'systemd-run');
      expectExit0(
        'systemd-run --user',
        await host.exec(systemdRun, [
          '--user',
          `--unit=${restartUnitLabel(job.slot)}`,
          '--collect',
          '--quiet',
          // the stack this runner brings up lives in the unit's cgroup; the default control-group kill
          // would take it down the moment the runner exits
          '--property=KillMode=process',
          '--',
          runner,
          job.path,
          'systemd-run',
        ]),
      );
      return null;
    },
  },
  fork: {
    unavailable: (host) => (host.onPath('bash') ? null : 'bash is not on PATH'),
    async start(host, job, runner) {
      const bash = binOrThrow(host, 'bash');
      // detached is the setsid; the inner `&` lets bash exit at once, so init adopts the runner
      // before teardown starts and no supervised process is left among its ancestors
      const result = await host.exec(
        bash,
        [
          '-c',
          'log=$1; shift; "$@" </dev/null >>"$log" 2>&1 & echo "$!"',
          'stack-restart',
          job.logPath,
          runner,
          job.path,
          'fork',
        ],
        { cwd: job.cwd, detached: true },
      );
      expectExit0('the double fork', result);
      const pid = Number.parseInt(result.stdout.trim(), 10);
      if (!Number.isInteger(pid) || pid <= 0)
        throw new Error(`the double fork printed no runner pid: ${result.stdout}`);
      return pid;
    },
  },
};

function onPath(bin: string, path: string): string | null {
  for (const dir of path.split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, bin);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      continue;
    }
  }
  return null;
}

function nodeLaunchHost(): LaunchHost {
  return {
    platform: process.platform,
    onPath: (bin) => onPath(bin, process.env.PATH ?? ''),
    exec: (cmd, args, opts = {}) =>
      new Promise((resolve) => {
        const child = spawn(cmd, args, {
          cwd: opts.cwd,
          detached: opts.detached ?? false,
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 30_000,
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (b: Buffer) => (stdout += b.toString()));
        child.stderr.on('data', (b: Buffer) => (stderr += b.toString()));
        child.on('error', (e) => resolve({ code: 1, stdout, stderr: stderr + e.message }));
        child.on('close', (code) => resolve({ code, stdout, stderr }));
      }),
  };
}

export class OsRestartLauncher implements RestartLauncher {
  private readonly log = new Logger(OsRestartLauncher.name);

  constructor(private readonly host: LaunchHost = nodeLaunchHost()) {}

  async launch(job: RestartJob): Promise<RestartLaunch> {
    const runner = this.host.onPath('stack-restart');
    if (!runner) throw new Error('stack-restart is not on PATH — run the control center inside the devenv');
    const passed: string[] = [];
    for (const kind of RESTART_LAUNCH_ORDER) {
      const branch = BRANCHES[kind];
      const why = branch.unavailable(this.host);
      if (why) {
        passed.push(`${kind}: ${why}`);
        continue;
      }
      try {
        const pid = await branch.start(this.host, job, runner);
        if (passed.length > 0) this.log.warn(`restart runner launched via ${kind} after ${passed.join('; ')}`);
        return { launcher: kind, pid };
      } catch (error) {
        passed.push(`${kind}: ${getErrorMessage(error)}`);
      }
    }
    throw new Error(`no launcher could start the restart runner (${passed.join('; ')})`);
  }
}
