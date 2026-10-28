import type { AgentOperationContext } from '@hydrahost/plugin-sdk';
import type { CollectionResult, WorkProgress } from '@repo/bridge-agent-protocol';
import type { z } from 'zod';

export type IntermediateMessage = WorkProgress | CollectionResult;

export interface HandlerContext extends AgentOperationContext {
  emit: (msg: IntermediateMessage) => Promise<void>;
  fetchArtifact?: (sha256: string, artifact: 'bundle' | 'unit' | 'config') => AsyncIterable<Uint8Array>;
  resultDelivered: Promise<void>;
}

export type Handler<TIn = unknown, TOut = unknown> = (input: TIn, ctx: HandlerContext) => Promise<TOut> | TOut;

export interface OperationSchema {
  input: z.ZodType;
  output: z.ZodType;
}

export type OperationCatalog = Readonly<Record<string, OperationSchema>>;

export interface Registration {
  input: z.ZodType;
  output: z.ZodType;
  handler: Handler;
}

export interface RegistrationLookup {
  get: (name: string) => Registration | undefined;
}

export interface OperationRegistry<C extends OperationCatalog> extends RegistrationLookup {
  register: <N extends keyof C & string>(
    name: N,
    handler: Handler<z.infer<C[N]['input']>, z.infer<C[N]['output']>>,
  ) => void;
  registerPlugin: (name: string, input: z.ZodType, output: z.ZodType, handler: Handler) => void;
  call: <N extends keyof C & string>(
    op: N,
    input: z.infer<C[N]['input']>,
    ctx: HandlerContext,
  ) => Promise<z.infer<C[N]['output']>>;
  clearForTests: () => void;
  replaceForTests: (name: string, handler: Handler) => void;
}

export function createOperationRegistry<C extends OperationCatalog>(catalog: C): OperationRegistry<C> {
  const handlers = new Map<string, Registration>();

  return {
    register: (name, handler) => {
      const schema = Object.hasOwn(catalog, name) ? catalog[name] : undefined;
      if (!schema) {
        throw new Error(`cannot register unknown operation: ${name}`);
      }
      if (handlers.has(name)) {
        throw new Error(`operation already registered: ${name}`);
      }
      handlers.set(name, {
        input: schema.input,
        output: schema.output,
        handler: handler as Handler,
      });
    },

    registerPlugin: (name, input, output, handler) => {
      if (handlers.has(name)) {
        throw new Error(`operation already registered: ${name}`);
      }
      handlers.set(name, { input, output, handler });
    },

    get: (name) => handlers.get(name),

    call: async (op, input, ctx) => {
      if (ctx.signal.aborted) throw new Error(`sub-op '${op}' skipped: parent operation was cancelled`);
      const reg = handlers.get(op);
      const schema = catalog[op];
      if (!reg || !schema) throw new Error(`sub-op not registered: ${op}`);
      const raw = await reg.handler(input, ctx);
      return schema.output.parse(raw);
    },

    clearForTests: () => handlers.clear(),

    replaceForTests: (name, handler) => {
      const existing = handlers.get(name);
      if (!existing) {
        throw new Error(`cannot replace unregistered operation: ${name}`);
      }
      handlers.set(name, { input: existing.input, output: existing.output, handler });
    },
  };
}
