import { HttpException, HttpStatus } from '@nestjs/common';

/** Thrown by an outbound client in sandbox mode instead of the call. */
export class SandboxOutboundBlockedException extends HttpException {
  constructor(readonly target: string) {
    super(`sandbox: outbound call to ${target} blocked`, HttpStatus.SERVICE_UNAVAILABLE);
  }
}
