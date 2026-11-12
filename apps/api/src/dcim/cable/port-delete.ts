import { ConflictException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import type { CableTerminationType, Prisma } from '@repo/database';
import { deleteWithoutCableEnds } from '@repo/device-domain';
import { CABLED_PORT_DELETE_MESSAGE, PORT_DELETE_RACE_MESSAGE } from '@repo/utils';

const refusals = {
  cabled: () => new ConflictException(CABLED_PORT_DELETE_MESSAGE),
  raced: () => new ConflictException(PORT_DELETE_RACE_MESSAGE),
};

export function deleteUncabledPorts<T>(
  terminationType: CableTerminationType,
  ids: string[],
  deletePorts: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return deleteWithoutCableEnds(ActiveRecordRegistry.client, terminationType, ids, deletePorts, refusals);
}
