import {
  definePlugin,
  type PluginZoneControllerResults,
  type PluginZoneControllerSagaEnqueueResult,
  type PluginZoneControllerSagaResult,
  type PluginZoneControllerSagas,
  type ZoneControllerPluginSagaDef,
} from '@hydrahost/plugin-sdk';
import { z } from 'zod';

export const echoPluginManifest = definePlugin({ id: 'echo-fixture', version: '0.0.0' });

export const ECHO_SAGA = 'echo';

export const EchoSagaPayloadSchema = z.object({
  device_id: z.string().min(1),
  message: z.string().min(1),
});

const EchoSagaResultSchema = z.object({
  echo: EchoSagaPayloadSchema,
});

type EchoSagaResult = z.infer<typeof EchoSagaResultSchema>;

export function buildEchoSaga(): ZoneControllerPluginSagaDef {
  return {
    name: ECHO_SAGA,
    steps: [
      {
        name: 'echo',
        operation: 'Echo the payload back to the hub',
        execute: async (ctx): Promise<EchoSagaResult> => ({ echo: EchoSagaPayloadSchema.parse(ctx.payload) }),
      },
    ],
  };
}

export class EchoHubClient {
  private readonly echoes = new Map<string, EchoSagaResult>();

  constructor(
    private readonly sagas: PluginZoneControllerSagas,
    results: PluginZoneControllerResults,
  ) {
    results.onResult(ECHO_SAGA, (result) => this.handleResult(result));
  }

  requestEcho(zoneId: string, deviceId: string, message: string): Promise<PluginZoneControllerSagaEnqueueResult> {
    return this.sagas.enqueue({ zoneId, saga: ECHO_SAGA, payload: { device_id: deviceId, message }, lockKey: zoneId });
  }

  echoFor(planId: string): EchoSagaResult | null {
    return this.echoes.get(planId) ?? null;
  }

  private handleResult(result: PluginZoneControllerSagaResult): void {
    if (result.kind !== 'step' || result.stepName !== 'echo' || result.status !== 'complete') return;
    const parsed = EchoSagaResultSchema.safeParse(result.result);
    if (parsed.success) this.echoes.set(result.planId, parsed.data);
  }
}
