import type { BrokkrEventHandler, BrokkrEventMap, BrokkrEventName, PluginEventBus } from '@hydrahost/plugin-sdk';
import { Logger } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type GrantRevoker,
  NetbirdZoneAccessEventSubscribers,
  type ZoneReconciler,
} from '../netbird-zone-access-event-subscribers';

class FakeEventBus implements PluginEventBus {
  private readonly handlers = new Map<BrokkrEventName, Array<(payload: unknown) => void | Promise<void>>>();

  async emit<E extends BrokkrEventName>(event: E, payload: BrokkrEventMap[E]): Promise<void> {
    await Promise.all((this.handlers.get(event) ?? []).map((invoke) => invoke(payload)));
  }

  on<E extends BrokkrEventName>(event: E, handler: BrokkrEventHandler<E>): () => void {
    const invoke = (payload: unknown): void | Promise<void> => handler(payload as BrokkrEventMap[E]);
    const list = this.handlers.get(event) ?? [];
    list.push(invoke);
    this.handlers.set(event, list);
    return () =>
      this.handlers.set(
        event,
        (this.handlers.get(event) ?? []).filter((fn) => fn !== invoke),
      );
  }

  off(): void {}
}

function makeSubscriber() {
  const bus = new FakeEventBus();
  const reconciler: ZoneReconciler = { reconcileZone: vi.fn(), teardownZone: vi.fn() };
  const grants: GrantRevoker = { revokeActiveForZone: vi.fn() };
  const subscriber = new NetbirdZoneAccessEventSubscribers(bus, reconciler, grants);
  return { bus, reconciler, grants, subscriber };
}

describe('NetbirdZoneAccessEventSubscribers', () => {
  let bus: FakeEventBus;
  let reconciler: ZoneReconciler;
  let grants: GrantRevoker;
  let subscriber: NetbirdZoneAccessEventSubscribers;

  beforeEach(() => {
    ({ bus, reconciler, grants, subscriber } = makeSubscriber());
    subscriber.onModuleInit();
  });

  it('reconciles the zone on zone.created', async () => {
    await bus.emit('zone.created', { id: 'zone-1', name: 'Zone One', networkType: 'PUBLIC' });
    expect(reconciler.reconcileZone).toHaveBeenCalledWith('zone-1');
  });

  it('revokes active grants then tears the zone down on zone.deactivated', async () => {
    await bus.emit('zone.deactivated', { id: 'zone-2' });
    expect(grants.revokeActiveForZone).toHaveBeenCalledWith('zone-2');
    expect(reconciler.teardownZone).toHaveBeenCalledWith('zone-2');
    expect(vi.mocked(grants.revokeActiveForZone).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(reconciler.teardownZone).mock.invocationCallOrder[0]!,
    );
  });

  it('tears the zone down even when grant revocation throws', async () => {
    const errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.mocked(grants.revokeActiveForZone).mockRejectedValueOnce(new Error('db down'));

    await expect(bus.emit('zone.deactivated', { id: 'zone-5' })).resolves.toBeUndefined();

    expect(reconciler.teardownZone).toHaveBeenCalledWith('zone-5');
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to revoke grants for zone zone-5'));
    errorSpy.mockRestore();
  });

  it('isolates handler failures and logs them', async () => {
    const errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.mocked(reconciler.reconcileZone).mockRejectedValueOnce(new Error('boom'));

    await expect(
      bus.emit('zone.created', { id: 'zone-3', name: 'Zone Three', networkType: 'PRIVATE' }),
    ).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('zone-3'));
    errorSpy.mockRestore();
  });

  it('releases every subscription on destroy', async () => {
    subscriber.onModuleDestroy();
    await bus.emit('zone.created', { id: 'zone-4', name: 'Zone Four', networkType: 'PUBLIC' });
    await bus.emit('zone.deactivated', { id: 'zone-4' });
    expect(reconciler.reconcileZone).not.toHaveBeenCalled();
    expect(reconciler.teardownZone).not.toHaveBeenCalled();
  });
});
