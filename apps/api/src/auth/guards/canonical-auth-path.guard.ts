import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import { isCanonicalAuthRequestPath } from '../auth-request-path';

@Injectable()
export class CanonicalAuthPathGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    // req.url is the string that express matched and that the library builds its own URL from
    const { url } = context.switchToHttp().getRequest<Request>();
    if (!isCanonicalAuthRequestPath(url)) throw new NotFoundException();
    return true;
  }
}
