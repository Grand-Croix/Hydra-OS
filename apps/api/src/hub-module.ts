import type { DynamicModule } from '@nestjs/common';

import { AppModule } from './app.module';
import { type HubPreflightOptions, runHubPreflight } from './common/bootstrap/hub-preflight';

// main.ts and the e2e specs both compose the hub here, so a test app checks its bindings as an image does
export async function composeHubModule(options: HubPreflightOptions): Promise<DynamicModule> {
  await runHubPreflight(options);
  return AppModule.withPluginBackends();
}
