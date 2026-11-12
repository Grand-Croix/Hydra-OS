#!/usr/bin/env node
// CLI for `validate` and `reconcile --once` over SimulatedDispatcher and an in-memory store
// (no DB, CA or network). The hub's NestJS stack module is the production runtime.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { parse as parseYaml } from 'yaml';

import { consoleLogger, SimulatedDispatcher, StackEngine } from './index.js';

interface LoadedDoc {
  path: string;
  doc: unknown;
}

/** Expand file/dir args into parsed YAML/JSON docs. */
function loadDocs(paths: string[]): LoadedDoc[] {
  const files: string[] = [];
  for (const p of paths) {
    const abs = resolve(p);
    if (statSync(abs).isDirectory()) {
      for (const f of readdirSync(abs)) {
        if (/\.(ya?ml|json)$/i.test(f)) files.push(join(abs, f));
      }
    } else {
      files.push(abs);
    }
  }
  return files.map((path) => ({ path, doc: parseYaml(readFileSync(path, 'utf8')) as unknown }));
}

/** Ephemeral engine (in-memory store, no CA) for one-shot commands. */
function newEngine(): StackEngine {
  return new StackEngine({
    dispatcher: new SimulatedDispatcher({ logger: consoleLogger }),
    logger: consoleLogger,
  });
}

function cmdValidate(paths: string[]): number {
  const engine = newEngine();
  let failures = 0;
  for (const { path, doc } of loadDocs(paths)) {
    const result = engine.validate(doc);
    if (result.ok) {
      process.stdout.write(`OK    ${path}\n`);
    } else {
      failures++;
      process.stdout.write(`FAIL  ${path}\n`);
      for (const e of result.errors) process.stdout.write(`        error:   ${e}\n`);
    }
    for (const w of result.warnings) process.stdout.write(`        warning: ${w}\n`);
  }
  return failures === 0 ? 0 : 1;
}

async function cmdReconcile(paths: string[]): Promise<number> {
  const engine = newEngine();
  for (const { doc } of loadDocs(paths)) await engine.submit(doc);
  const graphs = [];
  for (const summary of engine.list()) graphs.push(await engine.reconcile(summary.uid));
  process.stdout.write(`${JSON.stringify(graphs.length === 1 ? graphs[0] : graphs, null, 2)}\n`);
  return engine.list().every((s) => s.phase === 'Fulfilled') ? 0 : 1;
}

async function main(): Promise<number> {
  const [cmd, ...rest] = process.argv.slice(2);
  const paths = rest.filter((a) => !a.startsWith('-'));
  if (!cmd || paths.length === 0 || !['validate', 'reconcile'].includes(cmd)) {
    process.stderr.write('usage: stack-core <validate|reconcile> <file-or-dir>...\n');
    return 2;
  }
  return cmd === 'validate' ? cmdValidate(paths) : cmdReconcile(paths);
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
    process.exit(1);
  },
);
