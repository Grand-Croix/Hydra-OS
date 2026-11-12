/** `path` is relative to `/plugins/<pluginId>`. A `$name` segment takes `params[name]`, encoded, and the value must be
 * one non-empty segment, the unit that the host route matcher captures. @experimental */
export function pluginPath(pluginId: string, path: string, params: Readonly<Record<string, string>> = {}): string {
  const filled = path
    .split('/')
    .map((segment) => {
      if (!segment.startsWith('$')) return segment;
      const name = segment.slice(1);
      const value = params[name];
      if (value === undefined) throw new Error(`pluginPath: no value for $${name} in "${path}"`);
      if (value === '' || value.includes('/')) {
        throw new Error(`pluginPath: $${name} must be one non-empty path segment, got "${value}"`);
      }
      return encodeURIComponent(value);
    })
    .join('/');
  return filled === '' ? `/plugins/${pluginId}` : `/plugins/${pluginId}/${filled}`;
}
