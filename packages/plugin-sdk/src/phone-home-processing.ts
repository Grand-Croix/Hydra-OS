export const PLUGIN_PHONE_HOME_PROCESSING = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_PHONE_HOME_PROCESSING');

export interface PluginPhoneHomeProcessing {
  processLegacyPhoneHome(deviceId: string): Promise<void>;
  handleBearerPhoneHome(input: {
    authorizationHeader: string;
    ip: string | null;
    userAgent: string | null;
  }): Promise<void>;
}
