import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma/prisma.module';
import { SsoRoleMappingsRepository } from './sso-role-mapping.repository';

// Split out so AuthClientModule can depend on it without a cycle: OrganizationsModule already
// imports AuthClientModule, so the reverse import isn't an option.
@Module({
  imports: [PrismaModule],
  providers: [SsoRoleMappingsRepository],
  exports: [SsoRoleMappingsRepository],
})
export class SsoRoleMappingModule {}
