import type { PluginSagaName, PluginZoneControllerResultHandler } from '@hydrahost/plugin-sdk';
import { Injectable } from '@nestjs/common';

@Injectable()
export class PluginZctrlResultRouter {
  private readonly handlers = new Map<string, PluginZoneControllerResultHandler>();

  register(sagaName: PluginSagaName, handler: PluginZoneControllerResultHandler): () => void {
    if (this.handlers.has(sagaName)) {
      throw new Error(`A result handler for zone controller saga '${sagaName}' is already registered`);
    }
    this.handlers.set(sagaName, handler);
    return () => {
      if (this.handlers.get(sagaName) === handler) this.handlers.delete(sagaName);
    };
  }

  handlerFor(sagaName: string): PluginZoneControllerResultHandler | null {
    return this.handlers.get(sagaName) ?? null;
  }
}
