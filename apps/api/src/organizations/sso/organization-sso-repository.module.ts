import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma/prisma.module';
import { OrganizationSsoRepository } from './organization-sso.repository';

// Split out so AuthClientModule can depend on it without a cycle, same as SsoRoleMappingModule.
@Module({
  imports: [PrismaModule],
  providers: [OrganizationSsoRepository],
  exports: [OrganizationSsoRepository],
})
export class OrganizationSsoRepositoryModule {}
