declare module '@hydrahost/plugin-sdk' {
  interface HydraOsEventMap {
    'zone.created': {
      id: string;
      name: string;
      networkType: string;
    };
    'zone.deactivated': {
      id: string;
    };
  }
}

export {};
