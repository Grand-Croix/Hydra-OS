// each plugin's type-only ./config subpath augments this interface under its package name.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface PluginSettings {}

type KnownPluginEntry = {
  [P in keyof PluginSettings]: { package: P; enabled?: boolean; settings?: PluginSettings[P] };
}[keyof PluginSettings];

export type PluginEntry = KnownPluginEntry | { package: string; enabled?: boolean; settings?: Record<string, unknown> };

// the plain union does not check settings: a wrong or extra field matches the plain-string branch.
export type ExactEntry<E> = E extends { package: infer P }
  ? P extends keyof PluginSettings
    ? { package: P; enabled?: boolean; settings?: PluginSettings[P] }
    : E
  : never;
