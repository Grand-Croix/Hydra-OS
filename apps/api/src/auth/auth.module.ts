import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PluginRouteAudienceGuard } from 'src/plugin-host/plugin-route-audience.guard';
import { AuthClientModule } from './auth-client.module';
import { AuthController } from './auth.controller';
import { UnifiedIdentityGuard } from './unified-identity.guard';

@Module({
  controllers: [AuthController],
  imports: [AuthClientModule],
  providers: [
    {
      provide: APP_GUARD,
      useClass: UnifiedIdentityGuard,
    },
    // after the identity guard: Nest runs global guards in registration order, and the audience rule reads the identity
    {
      provide: APP_GUARD,
      useClass: PluginRouteAudienceGuard,
    },
  ],
  exports: [AuthClientModule],
})
export class AuthModule {}
