import { isPublicRoutableHost } from '@better-auth/core/utils/host';
import { discoverOIDCConfig, type HydratedOIDCConfig } from '@better-auth/sso';

export type SsoOidcDiscovery = (issuer: string) => Promise<HydratedOIDCConfig>;

export interface CreateSsoOidcDiscoveryOptions {
  trustedOrigins?: string[];
  trustAllOrigins?: boolean;
}

export const createSsoOidcDiscovery = ({
  trustedOrigins = [],
  trustAllOrigins = false,
}: CreateSsoOidcDiscoveryOptions = {}): SsoOidcDiscovery => {
  const isTrustedOrigin = (url: string): boolean => {
    if (trustAllOrigins) return true;
    try {
      const parsed = new URL(url);
      if (trustedOrigins.includes(parsed.origin)) return true;
      return parsed.protocol === 'https:' && isPublicRoutableHost(parsed.hostname);
    } catch {
      return false;
    }
  };
  return (issuer) => discoverOIDCConfig({ issuer, isTrustedOrigin });
};
