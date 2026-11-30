export class CodedOperationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    /** Ready-to-send OperationError.details; when set, nothing is lifted from the error itself. */
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'CodedOperationError';
  }
}
