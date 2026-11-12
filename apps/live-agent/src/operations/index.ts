import { registerAgentOperations } from './agent/index';
import { registerBenchmarkOperations } from './benchmark/index';
import { registerCollectionOperations } from './collection/index';
import { registerDeployOperations } from './deploy/index';
import { registerDiagnosticOperations } from './diagnostic/index';
import { registerStackOperations } from './stack/run-step';
import { registerStorageOperations } from './storage/index';
import { registerSystemOperations } from './system';
import { registerTestOperations } from './test/index';

// setup.* (bridge bootstrap secrets) lives in the private bridge-agent app, not here.
export function registerCoreOperations(options: {
  agentVersion: string;
  collectionSnapshotDir: string;
  deviceId: string;
  stacksEnabled: boolean;
}): void {
  registerAgentOperations();
  registerSystemOperations();
  registerCollectionOperations(options.agentVersion, options.collectionSnapshotDir);
  registerStorageOperations();
  registerDeployOperations();
  registerBenchmarkOperations();
  registerTestOperations();
  registerDiagnosticOperations();
  registerStackOperations({ deviceId: options.deviceId, stacksEnabled: options.stacksEnabled });
}
