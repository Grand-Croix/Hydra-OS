import type { SagaContext, SagaDef, SagaStepExecutor } from '../saga-framework/saga.types';
import { HYDRAOS_LIVE_WAIT_OPERATION, HYDRAOS_LIVE_WAIT_STEP } from './steps/wait-for-hydraos-live.step';

export interface CollectionSagaStepServices {
  waitForHydraOsLive: SagaStepExecutor;
  collectHardware: SagaStepExecutor;
  probeSerialPort: SagaStepExecutor;
}

export function buildInventoryCollectionSaga(steps: CollectionSagaStepServices): SagaDef {
  return {
    name: 'inventory_collection',
    steps: [
      {
        name: HYDRAOS_LIVE_WAIT_STEP,
        operation: HYDRAOS_LIVE_WAIT_OPERATION,
        execute: (ctx: SagaContext) => steps.waitForHydraOsLive.execute(ctx),
      },
      {
        name: 'collect_hardware',
        operation: 'Collect hardware facts',
        execute: (ctx: SagaContext) => steps.collectHardware.execute(ctx),
      },
      {
        name: 'probe_serial_port',
        operation: 'Probe BMC serial console via SOL',
        execute: (ctx: SagaContext) => steps.probeSerialPort.execute(ctx),
      },
    ],
  };
}
