import { HttpException, HttpStatus } from '@nestjs/common';

export class ZoneNotEnrolledError extends HttpException {
  constructor(readonly zoneId: string) {
    super(`Zone ${zoneId} is not enrolled for sealed transport; hub to bridge dispatch refused`, HttpStatus.CONFLICT);
  }
}
