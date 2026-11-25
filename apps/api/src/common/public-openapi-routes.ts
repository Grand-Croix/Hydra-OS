import 'reflect-metadata';

import pluginsConfig from '@hydrahost/plugins-config';
import { PATH_METADATA } from '@nestjs/common/constants';
import { isRecord } from '@repo/utils';
import { readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectModuleControllers, controllerHandlers, isClassRef, type ClassRef } from './controller-route-paths';

export function openApiOperationKey(method: string, path: string): string {
  return `${method.toUpperCase()} ${path.replace(/:(\w+)/g, '{$1}')}`;
}

function moduleClass(loaded: unknown): ClassRef | undefined {
  if (isClassRef(loaded)) return loaded;
  if (!isRecord(loaded)) return undefined;
  if (isClassRef(loaded.default)) return loaded.default;
  const nested: unknown = loaded.default;
  if (isRecord(nested) && isClassRef(nested.default)) return nested.default;
  return undefined;
}

function isRouteShape(value: unknown): value is { method: string; path: string } {
  return isRecord(value) && typeof value.method === 'string' && typeof value.path === 'string';
}

function routeOf(handler: object): { method: string; path: string } | undefined {
  const keys: unknown[] = Reflect.getMetadataKeys(handler);
  for (const key of keys) {
    const metadata: unknown = Reflect.getMetadata(key, handler);
    if (!isRecord(metadata) || !isRouteShape(metadata.appRoute)) continue;
    return { method: metadata.appRoute.method, path: metadata.appRoute.path };
  }
  return undefined;
}

function keysFrom(controllers: readonly ClassRef[]): Set<string> {
  const keys = new Set<string>();
  for (const controller of controllers) {
    for (const handler of controllerHandlers(controller)) {
      if (!handler.publicMark) continue;
      const route = routeOf(handler.ref);
      if (!route) continue;
      keys.add(openApiOperationKey(route.method, route.path));
    }
  }
  return keys;
}

function controllerTree(): string {
  return path.dirname(__dirname);
}

async function filesUnder(dir: string, out: string[]): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '__test__') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await filesUnder(full, out);
      continue;
    }
    if (entry.name.endsWith('.controller.ts') || entry.name.endsWith('.controller.js')) out.push(full);
  }
}

function classesIn(loaded: unknown): ClassRef[] {
  if (!isRecord(loaded)) return [];
  const classes: ClassRef[] = [];
  for (const value of Object.values(loaded)) {
    if (!isClassRef(value)) continue;
    if (Reflect.getMetadata(PATH_METADATA, value) === undefined) continue;
    classes.push(value);
  }
  return classes;
}

// Nest's tsc emit turns import() into require(), and require() rejects a file: URL.
export async function loadControllerModule(file: string): Promise<unknown> {
  if (file.endsWith('.js')) return createRequire(file)(file);
  return import(pathToFileURL(file).href);
}

async function hubControllers(): Promise<ClassRef[]> {
  const files: string[] = [];
  await filesUnder(controllerTree(), files);
  const loaded = await Promise.all(files.map((file) => loadControllerModule(file)));
  return loaded.flatMap((module) => classesIn(module));
}

async function pluginControllers(): Promise<ClassRef[]> {
  const classes: ClassRef[] = [];
  for (const entry of pluginsConfig) {
    if (!entry.enabled) continue;
    const load = entry.plugin.backendModule;
    if (!load) continue;
    const moduleRef = moduleClass(await load());
    if (!moduleRef) continue;
    classes.push(...(await collectModuleControllers(moduleRef)));
  }
  return classes;
}

async function collectPublicOperationKeys(): Promise<ReadonlySet<string>> {
  const [hub, plugins] = await Promise.all([hubControllers(), pluginControllers()]);
  const keys = keysFrom(hub);
  for (const key of keysFrom(plugins)) keys.add(key);
  return keys;
}

let pending: Promise<ReadonlySet<string>> | undefined;

export function publicContractOperationKeys(): Promise<ReadonlySet<string>> {
  pending ??= collectPublicOperationKeys().catch((error: unknown) => {
    pending = undefined;
    throw error;
  });
  return pending;
}
