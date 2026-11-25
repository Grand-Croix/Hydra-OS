import { HttpException, HttpStatus } from '@nestjs/common';

// 409 like ZoneNotEnrolledError: zone or device config blocks the step, not the request. Plain HttpException
// because an operator can fix it, and the unassign checkpoint lets the retry skip the finished teardown.
export class DefaultHostConfigMissingException extends HttpException {
  constructor(missing: string, fix: string) {
    super(`${missing}; ${fix} and retry End Rental.`, HttpStatus.CONFLICT);
  }
}
