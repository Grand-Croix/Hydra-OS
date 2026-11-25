import { HttpException, HttpStatus } from '@nestjs/common';

export class ZoneNotEnrolledError extends HttpException {
  constructor(readonly zoneId: string) {
    super(
      `Zone ${zoneId} is not enrolled for sealed transport; hub to zone controller dispatch refused`,
      HttpStatus.CONFLICT,
    );
  }
}
