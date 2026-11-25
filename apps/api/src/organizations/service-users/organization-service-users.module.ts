import { Module } from '@nestjs/common';
import { OrganizationApiKeysModule } from '../api-keys/organization-api-keys.module';
import { OrganizationServiceUsersController } from './organization-service-users.controller';
import { OrganizationServiceUsersService } from './organization-service-users.service';

@Module({
  imports: [OrganizationApiKeysModule],
  controllers: [OrganizationServiceUsersController],
  providers: [OrganizationServiceUsersService],
})
export class OrganizationServiceUsersModule {}
