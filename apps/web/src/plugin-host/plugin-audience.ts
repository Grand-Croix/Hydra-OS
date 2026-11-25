import type { PluginFrontendManifest } from '@hydrahost/plugin-sdk';

import type { ViewerAudienceFacts } from '~/hooks/plugin-host-context-query';

export type PluginAudience = NonNullable<PluginFrontendManifest['audience']>;

type AudienceRule = (facts: ViewerAudienceFacts) => boolean;

// null: the audience adds no rule, so the plugin loads for each viewer, signed in or not
const AUDIENCE_RULES: Record<PluginAudience, AudienceRule | null> = {
  tenant: null,
  operator: (facts) => facts.isOperatorAudience,
  staff: (facts) => facts.isStaff,
};

const AUDIENCES: ReadonlySet<string> = new Set(Object.keys(AUDIENCE_RULES));

function isPluginAudience(value: string): value is PluginAudience {
  return AUDIENCES.has(value);
}

/** The audience that the host applies. `undefined` for a value that is none of the audiences: a manifest is plain
 * data at run time, which the types do not bind. */
export function effectiveAudience(
  manifest: Pick<PluginFrontendManifest, 'audience' | 'operatorOnly'>,
): PluginAudience | undefined {
  const declared: string = manifest.audience ?? 'tenant';
  if (!isPluginAudience(declared)) return undefined;
  return declared === 'tenant' && manifest.operatorOnly ? 'operator' : declared;
}

export function audienceAllows(audience: PluginAudience, facts: ViewerAudienceFacts): boolean {
  const rule = AUDIENCE_RULES[audience];
  return rule === null || rule(facts);
}
