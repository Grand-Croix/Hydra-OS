import type { StepDispatch } from '@repo/bridge-agent-protocol';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { z } from 'zod';

type Step = z.infer<typeof StepDispatch>;

export interface Workdir {
  root: string;
  entrypoint: string;
  inputsDir: string;
  outputsDir: string;
}

export function workdirLayout(root: string): Workdir {
  return {
    root,
    entrypoint: join(root, 'payload', 'entrypoint.sh'),
    inputsDir: join(root, 'inputs'),
    outputsDir: join(root, 'out'),
  };
}

function inputText(value: Step['inputs'][number]['value']): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

export async function stageWorkdir(wd: Workdir, step: Step): Promise<void> {
  const payloadDir = join(wd.root, 'payload');
  await mkdir(payloadDir, { recursive: true, mode: 0o700 });
  await mkdir(wd.inputsDir, { mode: 0o700 });
  await mkdir(wd.outputsDir, { mode: 0o700 });

  if (step.command !== undefined) {
    await writeFile(wd.entrypoint, step.command, { mode: 0o755 });
  }
  for (const file of step.files ?? []) {
    const dest = resolve(payloadDir, file.path);
    if (!dest.startsWith(`${payloadDir}${sep}`)) throw new Error('payload file escapes the payload directory');
    await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
    await writeFile(dest, Buffer.from(file.content_base64, 'base64'), { mode: file.executable ? 0o755 : 0o644 });
  }

  const tfvars: Record<string, Step['inputs'][number]['value']> = {};
  for (const input of step.inputs) {
    await writeFile(join(wd.inputsDir, input.name), inputText(input.value), { mode: 0o600 });
    tfvars[input.name] = input.value;
  }
  await writeFile(join(wd.root, 'terraform.tfvars.json'), JSON.stringify(tfvars), { mode: 0o600 });
}

export function buildEnv(
  step: Step,
  wd: Workdir,
  extra: { deviceId: string; mode: 'chroot' | 'live' },
): Record<string, string> {
  const env: Record<string, string> = {
    PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    HOME: '/root',
    LANG: 'C.UTF-8',
  };
  for (const input of step.inputs) {
    env[`BROKKR_INPUT_${input.name.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`] = inputText(input.value);
  }
  Object.assign(env, step.context, {
    BROKKR_DISPATCH_ID: step.dispatch_id,
    BROKKR_STACK: step.stack,
    BROKKR_ROLE: step.role,
    BROKKR_STEP: step.step,
    BROKKR_HOST_ID: step.host_id,
    BROKKR_DEVICE_ID: extra.deviceId,
    BROKKR_MODE: extra.mode,
    BROKKR_TEARDOWN: step.teardown ? 'true' : 'false',
    BROKKR_WORKDIR: wd.root,
    BROKKR_INPUTS_DIR: wd.inputsDir,
    BROKKR_OUTPUTS_DIR: wd.outputsDir,
  });
  return env;
}
