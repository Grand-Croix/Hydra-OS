import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { isRecord } from '@repo/utils';
import * as yaml from 'js-yaml';

export const ENGINE_PLAN = JSON.stringify({ fallbackFullRebuild: false, reason: null, dataLoss: false, etaSec: 0, items: [] });

type ExecCallback = (err: Error | null, out?: { stdout: string; stderr: string }) => void;

export function desiredFleetSource(doc: Record<string, unknown> = {}): string {
  const path = join(mkdtempSync(join(tmpdir(), 'lab-desired-')), 'fleet.desired.yaml');
  writeFileSync(path, yaml.dump(doc));
  return path;
}

function documentAt(args: string[]): Record<string, unknown> {
  const doc = yaml.load(readFileSync(args[args.indexOf('--source') + 1], 'utf8'));
  return isRecord(doc) ? doc : {};
}

export function engineAnswers(seen: Record<string, unknown>[] = []) {
  return (_cmd: string, args: string[], _opts: unknown, cb: ExecCallback): void => {
    seen.push(documentAt(args));
    cb(null, { stdout: ENGINE_PLAN, stderr: '' });
  };
}

export function engineRefuses(reason: string, seen: Record<string, unknown>[] = []) {
  return (_cmd: string, args: string[], _opts: unknown, cb: ExecCallback): void => {
    seen.push(documentAt(args));
    cb(Object.assign(new Error('exit 4'), { code: 4, stdout: `${JSON.stringify({ error: reason })}\n`, stderr: '' }));
  };
}
