import type { PluginBridgeResultHandler, PluginSagaName } from '@hydrahost/plugin-sdk';
import { Injectable } from '@nestjs/common';

@Injectable()
export class PluginBridgeResultRouter {
  private readonly handlers = new Map<string, PluginBridgeResultHandler>();

  register(sagaName: PluginSagaName, handler: PluginBridgeResultHandler): () => void {
    if (this.handlers.has(sagaName)) {
      throw new Error(`A result handler for bridge saga '${sagaName}' is already registered`);
    }
    this.handlers.set(sagaName, handler);
    return () => {
      if (this.handlers.get(sagaName) === handler) this.handlers.delete(sagaName);
    };
  }

  handlerFor(sagaName: string): PluginBridgeResultHandler | null {
    return this.handlers.get(sagaName) ?? null;
  }
}
