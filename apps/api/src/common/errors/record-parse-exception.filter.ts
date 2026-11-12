import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import { RecordParseError } from '@repo/active-record';
import { Request, Response } from 'express';

// A corrupt row stays 500 (a data-integrity defect, not a client error), but logged with its model/row id/path.
@Catch(RecordParseError)
export class RecordParseExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(RecordParseExceptionFilter.name);

  catch(exception: RecordParseError, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    this.logger.error(
      `${request.method} ${request.url} -> 500: ${exception.model} row failed schema parse ` +
        `(id: ${exception.recordId ?? 'unknown'}): ${exception.issues
          .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
          .join('; ')}`,
    );

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      timestamp: new Date().toISOString(),
      path: request.url,
      message: 'Internal server error',
    });
  }
}
