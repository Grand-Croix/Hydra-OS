import { IS_PUBLIC_KEY } from '@hydrahost/plugin-sdk';
import { RequestMethod, type DynamicModule } from '@nestjs/common';
import { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import 'reflect-metadata';

export type ClassRef = abstract new (...args: never[]) => unknown;

export interface ControllerHandler {
  name: string;
  ref: object;
  method: string;
  paths: string[];
  publicMark: boolean;
}

export function isClassRef(value: unknown): value is ClassRef {
  return typeof value === 'function';
}

function toPathList(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.filter((entry): entry is string => typeof entry === 'string');
  return [];
}

function joinPath(prefix: string, path: string): string {
  const segments = [prefix, path].map((part) => part.replace(/^\/+|\/+$/g, '')).filter(Boolean);
  return `/${segments.join('/')}`;
}

function methodHandlers(controller: ClassRef): { name: string; ref: object }[] {
  const handlers: { name: string; ref: object }[] = [];
  const seen = new Set<string>();
  let proto: unknown = controller.prototype;
  while (typeof proto === 'object' && proto !== null && proto !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === 'constructor' || seen.has(name)) continue;
      seen.add(name);
      const descriptor = Object.getOwnPropertyDescriptor(proto, name);
      if (descriptor && typeof descriptor.value === 'function') handlers.push({ name, ref: descriptor.value });
    }
    proto = Object.getPrototypeOf(proto);
  }
  return handlers;
}

export function controllerHandlers(controller: ClassRef): ControllerHandler[] {
  const prefixes = toPathList(Reflect.getMetadata(PATH_METADATA, controller));
  const controllerPrefixes = prefixes.length > 0 ? prefixes : [''];
  const classMark: unknown = Reflect.getMetadata(IS_PUBLIC_KEY, controller);
  const handlers: ControllerHandler[] = [];
  for (const { name, ref } of methodHandlers(controller)) {
    const methodPaths = toPathList(Reflect.getMetadata(PATH_METADATA, ref));
    if (methodPaths.length === 0) continue;
    const verb: unknown = Reflect.getMetadata(METHOD_METADATA, ref);
    handlers.push({
      name,
      ref,
      method: RequestMethod[typeof verb === 'number' ? verb : RequestMethod.GET],
      paths: methodPaths.flatMap((methodPath) => controllerPrefixes.map((prefix) => joinPath(prefix, methodPath))),
      // the handler mark wins over the class mark, as Reflector.getAllAndOverride reads them in the identity guard
      publicMark: Boolean(Reflect.getMetadata(IS_PUBLIC_KEY, ref) ?? classMark),
    });
  }
  return handlers;
}

export function controllerRoutePaths(controller: ClassRef): string[] {
  return controllerHandlers(controller).flatMap((handler) => handler.paths);
}

async function resolveModuleEntry(
  pending: unknown,
): Promise<{ moduleRef?: ClassRef; controllers: unknown[]; imports: unknown[] }> {
  // Nest awaits an import entry before it reads it, and a Promise<DynamicModule> is a valid entry
  const entry: unknown = await pending;
  if (isClassRef(entry)) return { moduleRef: entry, controllers: [], imports: [] };
  if (typeof entry !== 'object' || entry === null) return { controllers: [], imports: [] };
  if ('forwardRef' in entry && typeof entry.forwardRef === 'function') {
    return resolveModuleEntry(entry.forwardRef());
  }
  const moduleRef = 'module' in entry && isClassRef(entry.module) ? entry.module : undefined;
  const controllers = 'controllers' in entry && Array.isArray(entry.controllers) ? entry.controllers : [];
  const imports = 'imports' in entry && Array.isArray(entry.imports) ? entry.imports : [];
  return { moduleRef, controllers, imports };
}

export async function collectModuleControllers(
  root: ClassRef | DynamicModule,
  skip: (entry: unknown) => boolean = () => false,
): Promise<ClassRef[]> {
  const controllers = new Set<ClassRef>();
  const visitedModules = new Set<ClassRef>();
  const queue: unknown[] = [root];
  while (queue.length > 0) {
    const entry = queue.shift();
    if (skip(entry)) continue;
    const { moduleRef, controllers: dynamicControllers, imports: dynamicImports } = await resolveModuleEntry(entry);
    for (const controller of dynamicControllers) if (isClassRef(controller)) controllers.add(controller);
    queue.push(...dynamicImports);
    if (!moduleRef || visitedModules.has(moduleRef)) continue;
    visitedModules.add(moduleRef);
    const staticControllers: unknown = Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, moduleRef);
    if (Array.isArray(staticControllers)) {
      for (const controller of staticControllers) if (isClassRef(controller)) controllers.add(controller);
    }
    const staticImports: unknown = Reflect.getMetadata(MODULE_METADATA.IMPORTS, moduleRef);
    if (Array.isArray(staticImports)) for (const entry of staticImports) queue.push(entry);
  }
  return [...controllers];
}

export async function moduleRoutes(root: ClassRef | DynamicModule): Promise<{ method: string; path: string }[]> {
  const controllers = await collectModuleControllers(root);
  return controllers.flatMap((controller) =>
    controllerHandlers(controller).flatMap(({ method, paths }) => paths.map((path) => ({ method, path }))),
  );
}
