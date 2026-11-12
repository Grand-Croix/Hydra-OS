import { INestApplicationContext } from '@nestjs/common';
import { requireSystemRoleId } from '@repo/auth/rbac';
import { OrganizationMembershipRole } from '@repo/database';
import { DEFAULT_OIDC_SCOPES, generateSsoVerificationToken } from '@repo/sso';
import { ssoProviderIdForOrganization } from 'src/organizations/sso/organization-sso.service';
import { PrismaClient } from '../../prisma/prisma.client';
import { resolveAuthBypassPolicy } from '../local-simulation';

const SSO_ORG_ID = '00000000-0000-0000-0000-000000000003';
const SSO_REQUIRED_ORG_ID = '00000000-0000-0000-0000-000000000004';
const SSO_OWNER_EMAIL = 'sso-owner@brokkr.local';
const SSO_INVITEE_EMAIL = 'sso-invitee@sso.brokkr.local';
const INVITATION_TTL_MS = 48 * 60 * 60 * 1000;

interface SsoProviderSpec {
  organizationId: string;
  domain: string;
  required: boolean;
}

const SSO_PROVIDER_SPECS: SsoProviderSpec[] = [
  { organizationId: SSO_ORG_ID, domain: 'sso.brokkr.local', required: false },
  { organizationId: SSO_REQUIRED_ORG_ID, domain: 'sso-required.brokkr.local', required: true },
];

function buildOidcConfig(issuer: string, clientId: string, clientSecret: string): string {
  return JSON.stringify({
    issuer,
    clientId,
    clientSecret,
    authorizationEndpoint: `${issuer}/auth`,
    tokenEndpoint: `${issuer}/token`,
    tokenEndpointAuthentication: 'client_secret_basic',
    jwksEndpoint: `${issuer}/keys`,
    discoveryEndpoint: `${issuer}/.well-known/openid-configuration`,
    userInfoEndpoint: `${issuer}/userinfo`,
    overrideUserInfo: false,
    scopes: [...DEFAULT_OIDC_SCOPES],
  });
}

async function seedInviteeInvitation(prisma: PrismaClient): Promise<void> {
  const invitee = await prisma.user.findUnique({ where: { email: SSO_INVITEE_EMAIL } });
  if (invitee) {
    console.info(`[bootstrap] sso invitee ${SSO_INVITEE_EMAIL} already exists — skip invitation`);
    return;
  }

  const inviter = await prisma.user.findUnique({ where: { email: SSO_OWNER_EMAIL } });
  if (!inviter) {
    console.info(`[bootstrap] sso owner ${SSO_OWNER_EMAIL} missing — skip invitation`);
    return;
  }

  const assignedRoleId = await requireSystemRoleId(prisma, OrganizationMembershipRole.Member);
  const pending = await prisma.invitation.findFirst({
    where: { email: SSO_INVITEE_EMAIL, organizationId: SSO_ORG_ID, status: 'pending' },
  });
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

  if (!pending) {
    await prisma.invitation.create({
      data: {
        email: SSO_INVITEE_EMAIL,
        organizationId: SSO_ORG_ID,
        assignedRoleId,
        status: 'pending',
        inviterId: inviter.id,
        expiresAt,
      },
    });
    console.info(`[bootstrap] created pending sso invitation for ${SSO_INVITEE_EMAIL}`);
    return;
  }

  if (pending.expiresAt <= new Date()) {
    await prisma.invitation.update({ where: { id: pending.id }, data: { expiresAt } });
    console.info(`[bootstrap] refreshed expired sso invitation for ${SSO_INVITEE_EMAIL}`);
  }
}

export async function seedSsoProviders(app: INestApplicationContext): Promise<void> {
  if (!resolveAuthBypassPolicy().seedBypassUser) return;

  const prisma = app.get(PrismaClient);
  const issuer = process.env.LOCAL_SSO_ISSUER || 'http://127.0.0.1:5556/dex';
  const clientId = process.env.LOCAL_SSO_CLIENT_ID || 'brokkr-local';
  const clientSecret = process.env.LOCAL_SSO_CLIENT_SECRET || 'brokkr-local-secret';
  const oidcConfig = buildOidcConfig(issuer, clientId, clientSecret);

  const verifiedAt = new Date();

  for (const spec of SSO_PROVIDER_SPECS) {
    const providerId = ssoProviderIdForOrganization(spec.organizationId);
    await prisma.ssoProvider.upsert({
      where: { providerId },
      update: {
        issuer,
        domain: spec.domain,
        oidcConfig,
        organizationId: spec.organizationId,
        enabled: true,
        required: spec.required,
        domainVerifiedAt: verifiedAt,
      },
      create: {
        providerId,
        issuer,
        domain: spec.domain,
        oidcConfig,
        organizationId: spec.organizationId,
        enabled: true,
        required: spec.required,
        domainVerificationToken: generateSsoVerificationToken(),
        domainVerifiedAt: verifiedAt,
      },
    });
    console.info(`[bootstrap] sso provider ${providerId} reconciled for domain ${spec.domain}`);
  }

  await seedInviteeInvitation(prisma);
}
