/**
 * Parsers for a Nomad env template (`KEY=value` lines, Go template expressions in braces).
 * The sandbox and preview specs pin their templates through these so one definition decides
 * what a key and a static value are.
 */
export function envTemplateStaticKeys(template: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of template.split('\n')) {
    const groups = /^(?<key>[A-Z0-9_]+)=(?<value>.*)$/.exec(line)?.groups;
    const key = groups?.key;
    const value = groups?.value;
    if (key !== undefined && value !== undefined && !value.includes('{{')) env[key] = value;
  }
  return env;
}

export function envTemplateKeys(template: string): Set<string> {
  const keys = new Set<string>();
  for (const match of template.matchAll(/^(?<key>[A-Z0-9_]+)=/gm)) {
    const key = match.groups?.key;
    if (key !== undefined) keys.add(key);
  }
  return keys;
}
