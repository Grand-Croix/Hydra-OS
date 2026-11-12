export const PLUGIN_LIFECYCLE = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_LIFECYCLE');

export interface AbortDeferredOptions {
  /** True when the plugin already told the customer why the job ended. The host then sends no failure notice.
   * @experimental */
  customerNotified?: boolean;
}

export interface PluginLifecycleControl {
  resumeDeferred(jobId: string): Promise<boolean>;

  abortDeferred(jobId: string, reason: string, options?: AbortDeferredOptions): Promise<boolean>;
}
