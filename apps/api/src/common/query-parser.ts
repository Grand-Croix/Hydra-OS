import type { NestExpressApplication } from '@nestjs/platform-express';

// Express 5 defaults to the simple parser, which leaves the ts-rest client's `tagId[0]=…` as a literal key.
export function useExtendedQueryParser(app: NestExpressApplication): void {
  app.set('query parser', 'extended');
}
