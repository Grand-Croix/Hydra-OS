import { Module } from '@nestjs/common';
import { AuthClientModule } from 'src/auth/auth-client.module';
import { OrganizationApiKeysController } from './organization-api-keys.controller';
import { OrganizationApiKeysService } from './organization-api-keys.service';

@Module({
  imports: [AuthClientModule],
  controllers: [OrganizationApiKeysController],
  providers: [OrganizationApiKeysService],
  exports: [OrganizationApiKeysService],
})
export class OrganizationApiKeysModule {}
