import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import { CORE_STEP_SPECS } from '@repo/local-lab-contract';

import { defineStepImpl, HarnessFailure, StepFailure } from './index';

const E2E_DIR = fileURLToPath(new URL('../../', import.meta.url));
const REPO_VITEST = fileURLToPath(new URL('../../../../../../node_modules/.bin/vitest', import.meta.url));
const NOT_SUITES = new Set(['scenario.test.ts', 'plan.test.ts']);

const ReportSchema = z.object({
  testResults: z.array(
    z.object({
      assertionResults: z.array(z.object({ fullName: z.string().default(''), status: z.string() })).default([]),
    }),
  ),
});

function runVitest(file: string, outFile: string): Promise<number | null> {
  const bin = process.env.SIM_VITEST_BIN ?? REPO_VITEST;
  const args = ['run', file, '--config', './vitest.config.ts', '--root', '.', '--reporter=default', '--reporter=json'];
  return new Promise((resolve, reject) => {
    const child = spawn(bin, [...args, `--outputFile.json=${outFile}`], {
      cwd: E2E_DIR,
      stdio: 'inherit',
      env: process.env,
    });
    child.on('error', (error) => reject(new HarnessFailure(error)));
    child.on('close', (code) => resolve(code));
  });
}

function parseSuiteArgs(raw: unknown): { file: string } {
  const { file } = CORE_STEP_SPECS['suite.run'].with.parse(raw);
  if (NOT_SUITES.has(file) || !existsSync(join(E2E_DIR, file)))
    throw new Error(`'${file}' is not a ts-e2e suite that ships in ${E2E_DIR}`);
  return { file };
}

export const suiteRunStep = defineStepImpl({
  id: 'suite.run',
  needsDevice: false,
  parseArgs: parseSuiteArgs,
  run: async ({ args: { file } }) => {
    const outFile = join(mkdtempSync(join(tmpdir(), 'suite-')), 'results.json');
    const code = await runVitest(file, outFile);
    const report = existsSync(outFile)
      ? ReportSchema.parse(JSON.parse(readFileSync(outFile, 'utf8')))
      : { testResults: [] };
    const cases = report.testResults
      .flatMap((r) => r.assertionResults)
      .map((a) => ({ name: a.fullName, status: a.status }));
    const failed = cases.filter((c) => c.status === 'failed').length;
    const outputs = { passed: cases.filter((c) => c.status === 'passed').length, failed, cases };
    if (code !== 0 || failed > 0)
      throw new StepFailure(`suite '${file}' failed (${failed} case(s), exit ${code})`, outputs);
    return outputs;
  },
});
