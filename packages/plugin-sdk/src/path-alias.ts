/** The HTTP methods that a path alias can name.
 * @experimental */
export const PATH_ALIAS_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

/** @experimental */
export type PathAliasMethod = (typeof PATH_ALIAS_METHODS)[number];

/** One old path that the host rewrites to a route of this plugin until `endsOn`.
 * @experimental */
export interface PluginPathAlias {
  /** name of the old API area, lower-case words joined by `-`. Outside `/api/v1/admin/` it is the first segment below `/api/v1/`. */
  domain: string;
  method: PathAliasMethod;
  /** the old path, with `:name` parameters. The host accepts a path below `/api/v1/admin/` that starts with a literal segment there, or a path at or below `/api/v1/<domain>` outside `admin` and `plugins`. */
  from: string;
  /** the path of a route of this plugin, with the same parameter names */
  to: string;
  /** `YYYY-MM-DD`, the day on which the old path became deprecated */
  since: string;
  /** `YYYY-MM-DD`. From 00:00 UTC of this day the host answers 410 for the old path. */
  endsOn: string;
}
