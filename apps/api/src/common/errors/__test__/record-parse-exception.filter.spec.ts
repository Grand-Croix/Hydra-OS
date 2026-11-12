import { ArgumentsHost, HttpStatus, Logger } from '@nestjs/common';
import { RecordParseError } from '@repo/active-record';
import { describe, expect, it, vi } from 'vitest';
import { RecordParseExceptionFilter } from '../record-parse-exception.filter';

function host(url = '/api/v1/devices') {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const argsHost = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ url, method: 'GET' }),
    }),
  } as unknown as ArgumentsHost;
  return { argsHost, status, json };
}

describe('RecordParseExceptionFilter', () => {
  const filter = new RecordParseExceptionFilter();

  it('answers a generic 500, never the raw parse issues, to the client', () => {
    const { argsHost, status, json } = host();
    filter.catch(
      new RecordParseError('Router', 'device-1', [{ path: ['router'], message: 'Expected object, received null' } as never]),
      argsHost,
    );
    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 500, message: 'Internal server error' }),
    );
    const body = JSON.stringify(json.mock.calls[0][0]);
    expect(body).not.toContain('device-1');
    expect(body).not.toContain('Expected object, received null');
  });

  it('logs the model, row id and failing path server-side for diagnosis', () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { argsHost } = host();
    filter.catch(
      new RecordParseError('Router', 'device-1', [{ path: ['router'], message: 'Expected object, received null' } as never]),
      argsHost,
    );
    expect(error).toHaveBeenCalledOnce();
    expect(error.mock.calls[0][0]).toContain('Router');
    expect(error.mock.calls[0][0]).toContain('device-1');
    expect(error.mock.calls[0][0]).toContain('router: Expected object, received null');
    error.mockRestore();
  });
});
