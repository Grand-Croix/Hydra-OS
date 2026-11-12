export class CodecError extends Error {
  override readonly name = 'CodecError';

  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
  }
}
