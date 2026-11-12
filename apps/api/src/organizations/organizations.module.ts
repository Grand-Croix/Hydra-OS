import { forwardRef, Module } from '@nestjs/common';
import { AuthClientModule } from 'src/auth/auth-client.module';
import { RedisModule } from 'src/common/redis';
import { DeploymentsModule } from 'src/deployments/deployments.module';
import { WebhookModule } from 'src/webhook/webhook.module';
import { EmailModule } from '../email/email.module';
import { PrismaModule } from '../prisma/prisma.module';
import { OrganizationApiKeysController } from './api-keys/organization-api-keys.controller';
import { OrganizationApiKeysService } from './api-keys/organization-api-keys.service';
import { OrganizationInvitationsController } from './invitations/organization-invitations.controller';
import { OrganizationInvitationsService } from './invitations/organization-invitations.service';
import { OrganizationMembershipsController } from './members/organization-members.controller';
import { OrganizationMembershipsService } from './members/organization-members.service';
import { MembershipCoreModule } from './membership-core.module';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsRepository } from './organizations.repository';
import { OrganizationsService } from './organizations.service';
import { ORGANIZATIONS_SERVICE } from './organizations.tokens';
import { OrganizationSsoRepositoryModule } from './sso/organization-sso-repository.module';
import { OrganizationSsoController } from './sso/organization-sso.controller';
import { OrganizationSsoService } from './sso/organization-sso.service';
import { SsoDomainCheckThrottleGuard } from './sso/sso-domain-check.guard';
import { DnsSsoDomainTxtResolver, SSO_DOMAIN_TXT_RESOLVER } from './sso/sso-domain-txt-resolver';
import { SsoRoleMappingModule } from './sso/sso-role-mapping.module';
import { SsoVerifyDomainThrottleGuard } from './sso/sso-verify-domain.guard';
import { OrganizationWebhooksController } from './webhooks/organization-webhooks.controller';
import { OrganizationWebhooksService } from './webhooks/organization-webhooks.service';

@Module({
  imports: [
    PrismaModule,
    EmailModule,
    forwardRef(() => DeploymentsModule),
    WebhookModule,
    AuthClientModule,
    MembershipCoreModule,
    SsoRoleMappingModule,
    OrganizationSsoRepositoryModule,
    RedisModule,
  ],
  controllers: [
    OrganizationMembershipsController,
    OrganizationInvitationsController,
    OrganizationApiKeysController,
    OrganizationWebhooksController,
    OrganizationSsoController,
    OrganizationsController,
  ],
  providers: [
    OrganizationsService,
    {
      provide: ORGANIZATIONS_SERVICE,
      useExisting: OrganizationsService,
    },
    OrganizationsRepository,
    OrganizationMembershipsService,
    OrganizationApiKeysService,
    OrganizationInvitationsService,
    OrganizationWebhooksService,
    OrganizationSsoService,
    SsoDomainCheckThrottleGuard,
    SsoVerifyDomainThrottleGuard,
    { provide: SSO_DOMAIN_TXT_RESOLVER, useClass: DnsSsoDomainTxtResolver },
  ],
  exports: [
    OrganizationsService,
    ORGANIZATIONS_SERVICE,
    OrganizationMembershipsService,
    OrganizationInvitationsService,
    OrganizationWebhooksService,
  ],
})
export class OrganizationsModule {}
