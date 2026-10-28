declare module '@hydrahost/plugin-sdk' {
  interface BrokkrEventMap {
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
