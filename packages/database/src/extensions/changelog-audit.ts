import { PrismaPg } from '@prisma/adapter-pg';
import { isRecord } from '@repo/utils';
import { Prisma } from '../../generated/js/client.js';
import { AUDITED_TABLES } from '../audited-tables.js';
import { applyChangelogAuditSettings, type ChangelogAuditActor, type ChangelogAuditQuery } from '../changelog-audit.js';

type WriteClient = Pick<Prisma.TransactionClient, 'device' | 'server'>;

const WRITE_OPERATIONS = [
  'create',
  'createMany',
  'createManyAndReturn',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'upsert',
  'delete',
  'deleteMany',
] as const;

type WriteOperation = (typeof WRITE_OPERATIONS)[number];

// Same list the trigger covers. A new entry fails typecheck until runAuditedWrite handles it.
const AUDITED_MODELS = AUDITED_TABLES;

type AuditedModel = (typeof AUDITED_MODELS)[number];

// Prisma's interactive-transaction defaults, named because each audited write is its own BEGIN/set_config/COMMIT.
export const CHANGELOG_AUDIT_TRANSACTION = { maxWait: 2_000, timeout: 5_000 };

// Prisma 7.3 puts the open transaction on __internalParams.transaction.kind ('itx' or 'batch').
export function changelogRequestHasTransaction(input: object): boolean {
  if (!('__internalParams' in input)) return false;
  const internal = input.__internalParams;
  if (!isRecord(internal) || !isRecord(internal.transaction)) return false;
  const kind = internal.transaction.kind;
  return kind === 'itx' || kind === 'batch';
}

function isAuditedModel(model: string | undefined): model is AuditedModel {
  return AUDITED_MODELS.some((candidate) => candidate === model);
}

function isWriteOperation(operation: string): operation is WriteOperation {
  return WRITE_OPERATIONS.some((candidate) => candidate === operation);
}

// $allOperations passes one args union for every write, so each operation narrows it before the delegate call.
function isDeviceCreate(args: unknown): args is Prisma.DeviceCreateArgs {
  return isRecord(args);
}
function isDeviceCreateMany(args: unknown): args is Prisma.DeviceCreateManyArgs {
  return isRecord(args);
}
function isDeviceCreateManyAndReturn(args: unknown): args is Prisma.DeviceCreateManyAndReturnArgs {
  return isRecord(args);
}
function isDeviceUpdate(args: unknown): args is Prisma.DeviceUpdateArgs {
  return isRecord(args);
}
function isDeviceUpdateMany(args: unknown): args is Prisma.DeviceUpdateManyArgs {
  return isRecord(args);
}
function isDeviceUpdateManyAndReturn(args: unknown): args is Prisma.DeviceUpdateManyAndReturnArgs {
  return isRecord(args);
}
function isDeviceUpsert(args: unknown): args is Prisma.DeviceUpsertArgs {
  return isRecord(args);
}
function isDeviceDelete(args: unknown): args is Prisma.DeviceDeleteArgs {
  return isRecord(args);
}
function isDeviceDeleteMany(args: unknown): args is Prisma.DeviceDeleteManyArgs {
  return isRecord(args);
}
function isServerCreate(args: unknown): args is Prisma.ServerCreateArgs {
  return isRecord(args);
}
function isServerCreateMany(args: unknown): args is Prisma.ServerCreateManyArgs {
  return isRecord(args);
}
function isServerCreateManyAndReturn(args: unknown): args is Prisma.ServerCreateManyAndReturnArgs {
  return isRecord(args);
}
function isServerUpdate(args: unknown): args is Prisma.ServerUpdateArgs {
  return isRecord(args);
}
function isServerUpdateMany(args: unknown): args is Prisma.ServerUpdateManyArgs {
  return isRecord(args);
}
function isServerUpdateManyAndReturn(args: unknown): args is Prisma.ServerUpdateManyAndReturnArgs {
  return isRecord(args);
}
function isServerUpsert(args: unknown): args is Prisma.ServerUpsertArgs {
  return isRecord(args);
}
function isServerDelete(args: unknown): args is Prisma.ServerDeleteArgs {
  return isRecord(args);
}
function isServerDeleteMany(args: unknown): args is Prisma.ServerDeleteManyArgs {
  return isRecord(args);
}

function rejectArgs(model: AuditedModel, operation: WriteOperation): Promise<never> {
  return Promise.reject(new Error(`changelog audit ${model}.${operation} args were not an object`));
}

function runAuditedWrite(
  tx: WriteClient,
  model: AuditedModel,
  operation: WriteOperation,
  args: unknown,
): Promise<unknown> {
  switch (model) {
    case 'Device':
      switch (operation) {
        case 'create':
          return isDeviceCreate(args) ? tx.device.create(args) : rejectArgs(model, operation);
        case 'createMany':
          return isDeviceCreateMany(args) ? tx.device.createMany(args) : rejectArgs(model, operation);
        case 'createManyAndReturn':
          return isDeviceCreateManyAndReturn(args) ? tx.device.createManyAndReturn(args) : rejectArgs(model, operation);
        case 'update':
          return isDeviceUpdate(args) ? tx.device.update(args) : rejectArgs(model, operation);
        case 'updateMany':
          return isDeviceUpdateMany(args) ? tx.device.updateMany(args) : rejectArgs(model, operation);
        case 'updateManyAndReturn':
          return isDeviceUpdateManyAndReturn(args) ? tx.device.updateManyAndReturn(args) : rejectArgs(model, operation);
        case 'upsert':
          return isDeviceUpsert(args) ? tx.device.upsert(args) : rejectArgs(model, operation);
        case 'delete':
          return isDeviceDelete(args) ? tx.device.delete(args) : rejectArgs(model, operation);
        case 'deleteMany':
          return isDeviceDeleteMany(args) ? tx.device.deleteMany(args) : rejectArgs(model, operation);
        default: {
          const _exhaustive: never = operation;
          return _exhaustive;
        }
      }
    case 'Server':
      switch (operation) {
        case 'create':
          return isServerCreate(args) ? tx.server.create(args) : rejectArgs(model, operation);
        case 'createMany':
          return isServerCreateMany(args) ? tx.server.createMany(args) : rejectArgs(model, operation);
        case 'createManyAndReturn':
          return isServerCreateManyAndReturn(args) ? tx.server.createManyAndReturn(args) : rejectArgs(model, operation);
        case 'update':
          return isServerUpdate(args) ? tx.server.update(args) : rejectArgs(model, operation);
        case 'updateMany':
          return isServerUpdateMany(args) ? tx.server.updateMany(args) : rejectArgs(model, operation);
        case 'updateManyAndReturn':
          return isServerUpdateManyAndReturn(args) ? tx.server.updateManyAndReturn(args) : rejectArgs(model, operation);
        case 'upsert':
          return isServerUpsert(args) ? tx.server.upsert(args) : rejectArgs(model, operation);
        case 'delete':
          return isServerDelete(args) ? tx.server.delete(args) : rejectArgs(model, operation);
        case 'deleteMany':
          return isServerDeleteMany(args) ? tx.server.deleteMany(args) : rejectArgs(model, operation);
        default: {
          const _exhaustive: never = operation;
          return _exhaustive;
        }
      }
    default: {
      const _exhaustive: never = model;
      return _exhaustive;
    }
  }
}

function route<A, R>(
  input: { args: A; query: (args: A) => Promise<R> } & object,
  lookup: () => ChangelogAuditActor | null,
  open: <T>(fn: (tx: WriteClient) => Promise<T>) => Promise<T>,
  model: AuditedModel,
  operation: WriteOperation,
): Promise<R | unknown> {
  if (changelogRequestHasTransaction(input) || lookup() === null) return input.query(input.args);
  return open((tx) => runAuditedWrite(tx, model, operation, input.args));
}

export function createChangelogAuditExtension(
  open: <T>(fn: (tx: WriteClient) => Promise<T>) => Promise<T>,
  lookup: () => ChangelogAuditActor | null,
) {
  return Prisma.defineExtension({
    name: 'changelogAudit',
    query: {
      $allModels: {
        $allOperations(input) {
          if (!isAuditedModel(input.model) || !isWriteOperation(input.operation)) return input.query(input.args);
          return route(input, lookup, open, input.model, input.operation);
        },
      },
    },
  });
}

interface AuditedTransaction {
  executeRaw(query: ChangelogAuditQuery): Promise<unknown>;
}

export async function openAuditedTransaction<T extends AuditedTransaction>(
  start: () => Promise<T>,
  lookup: () => ChangelogAuditActor | null,
): Promise<T> {
  const tx = await start();
  const actor = lookup();
  if (actor) await applyChangelogAuditSettings((query) => tx.executeRaw(query), actor);
  return tx;
}

export function bindChangelogAudit(factory: PrismaPg, lookup: () => ChangelogAuditActor | null): PrismaPg {
  const connect = factory.connect.bind(factory);
  factory.connect = async () => {
    const adapter = await connect();
    const startTransaction = adapter.startTransaction.bind(adapter);
    adapter.startTransaction = (isolationLevel) =>
      openAuditedTransaction(() => startTransaction(isolationLevel), lookup);
    return adapter;
  };
  return factory;
}
