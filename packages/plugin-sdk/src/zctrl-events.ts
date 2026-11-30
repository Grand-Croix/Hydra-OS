// Event names are wire values the zone controller emits, so they keep their shipped spelling.
declare module './events' {
  interface HydraOsEventMap {
    'bridge.leadership.changed': { instanceId: string; isLeader: boolean };
    'bridge.saga.step.completed': { sagaName: string; stepName: string; planId: string };
    'bridge.saga.completed': { sagaName: string; planId: string };
    'bridge.saga.failed': { sagaName: string; planId: string; error: string | null };
  }
}

export {};
