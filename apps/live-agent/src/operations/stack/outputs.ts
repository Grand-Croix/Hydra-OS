import { STACK_MAX_OUTPUT_CHARS, STACK_MAX_OUTPUTS_TOTAL_CHARS, type OutputSpec } from '@repo/bridge-agent-protocol';
import { readFile, realpath, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import type { z } from 'zod';

export async function captureOutputs(
  outputsDir: string,
  specs: ReadonlyArray<z.infer<typeof OutputSpec>>,
  warnings: string[],
): Promise<Record<string, string>> {
  const outputs: Record<string, string> = {};
  if (specs.length === 0) return outputs;
  const root = await realpath(outputsDir);
  let total = 0;
  for (const spec of specs) {
    let resolved: string;
    try {
      resolved = await realpath(join(outputsDir, spec.path));
    } catch {
      warnings.push(`output_missing:${spec.name}`);
      continue;
    }
    if (!resolved.startsWith(`${root}${sep}`)) {
      warnings.push(`output_escape:${spec.name}`);
      continue;
    }
    let content: string;
    try {
      const info = await stat(resolved);
      if (!info.isFile()) {
        warnings.push(`output_missing:${spec.name}`);
        continue;
      }
      if (info.size > STACK_MAX_OUTPUT_CHARS) {
        warnings.push(`output_oversize:${spec.name}`);
        continue;
      }
      content = await readFile(resolved, 'utf-8');
    } catch {
      warnings.push(`output_missing:${spec.name}`);
      continue;
    }
    if (content.length > STACK_MAX_OUTPUT_CHARS || total + content.length > STACK_MAX_OUTPUTS_TOTAL_CHARS) {
      warnings.push(`output_oversize:${spec.name}`);
      continue;
    }
    total += content.length;
    outputs[spec.name] = content;
  }
  return outputs;
}
