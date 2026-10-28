import { PLUGIN_REQUEST_CONTEXT, type PluginRequestContext } from '@hydrahost/plugin-sdk';
import { CanActivate, Inject, Injectable } from '@nestjs/common';

@Injectable()
export class InstanceOperatorGuard implements CanActivate {
  constructor(@Inject(PLUGIN_REQUEST_CONTEXT) private readonly ctx: PluginRequestContext) {}

  canActivate(): boolean {
    this.ctx.requireInstanceOperator();
    return true;
  }
}
