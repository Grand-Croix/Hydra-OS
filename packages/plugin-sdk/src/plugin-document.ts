import type { PluginCspContribution } from './plugin-csp';

/** Response headers that a plugin document can set. Each allowed value only adds isolation.
 * @experimental */
export interface PluginDocumentHeaders {
  'Cross-Origin-Embedder-Policy'?: 'credentialless' | 'require-corp';
  'Cross-Origin-Opener-Policy'?: 'same-origin';
}

/** A page that the hub serves with its own headers and CSP while the plugin is enabled.
 * @experimental */
export interface PluginDocument {
  /** Request paths of the page: `/<id>`, `/<id>/`, or a path that starts with `/<id>/` or `/<id>.`. */
  paths: readonly string[];
  /** The `.html` file of the web bundle that the hub serves for `paths`. The hub claims this path too. */
  file?: string;
  headers?: PluginDocumentHeaders;
  /** CSP sources for this page only. The page gets no `csp` sources of any plugin. */
  csp?: PluginCspContribution;
}
