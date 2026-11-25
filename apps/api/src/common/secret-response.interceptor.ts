import { SECRET_RESPONSE } from '@hydrahost/plugin-sdk/nest';
import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { Observable } from 'rxjs';

// express adds a weak etag in res.send and then answers 304 to a fresh request; both inputs go before the handler runs
@Injectable()
export class SecretResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() === 'http' && this.reflector.get(SECRET_RESPONSE, context.getHandler()) === true) {
      const http = context.switchToHttp();
      const request = http.getRequest<Request>();
      const response = http.getResponse<Response>();
      delete request.headers['if-none-match'];
      delete request.headers['if-modified-since'];
      const setHeader = response.setHeader.bind(response);
      response.setHeader = (name, value) => (name.toLowerCase() === 'etag' ? response : setHeader(name, value));
    }
    return next.handle();
  }
}
