import { createOperationRegistry } from '@repo/agent-runtime';
import { deviceCatalog } from '@repo/bridge-agent-protocol';

export type { Handler, HandlerContext, IntermediateMessage } from '@repo/agent-runtime';

export const deviceOperations = createOperationRegistry(deviceCatalog);

export const {
  register: registerOperation,
  registerPlugin: registerPluginOperation,
  get: getHandler,
  clearForTests: clearOperationsForTests,
  replaceForTests: replaceOperationForTests,
} = deviceOperations;
