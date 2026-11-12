import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma/prisma.module';
import { OrganizationInvitationsRepository } from './invitations/organization-invitations.repository';
import { OrganizationMembershipsRepository } from './members/organization-members.repository';

@Module({
  imports: [PrismaModule],
  providers: [OrganizationInvitationsRepository, OrganizationMembershipsRepository],
  exports: [OrganizationInvitationsRepository, OrganizationMembershipsRepository],
})
export class MembershipCoreModule {}
