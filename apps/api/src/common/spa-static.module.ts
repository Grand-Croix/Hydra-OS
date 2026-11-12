import { DynamicModule, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import type { NextFunction, Request, Response } from 'express';
import type { ServerResponse } from 'http';
import { join } from 'path';

const HASHED_ASSET_CACHE = 'public, max-age=31536000, immutable';
// index.html names the build's hashed entry, so browsers and proxies must revalidate it on every load.
const REVALIDATE_CACHE = 'no-cache';

// setHeaders runs before send's own Cache-Control default, which skips a header that is already set.
function cacheControl(value: string) {
  return (res: ServerResponse) => {
    res.setHeader('Cache-Control', value);
  };
}

// During a rolling deploy one build's index.html can name an asset only the other build has. Until a
// file is actually served, an /assets/* response must not be cached, or the 404 outlives the rollout.
function noStoreUntilServed(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  next();
}

/** Serves a Vite SPA build: hashed /assets/* as immutable, everything else revalidated, client routes as index.html. */
@Module({})
export class SpaStaticModule implements NestModule {
  static forRoot(distPath: string): DynamicModule {
    return {
      module: SpaStaticModule,
      imports: [
        ServeStaticModule.forRoot(
          {
            rootPath: join(distPath, 'assets'),
            serveRoot: '/assets',
            // A miss under /assets is a real 404: index.html in its place fails the module load as text/html.
            exclude: ['/assets/{*path}'],
            serveStaticOptions: {
              fallthrough: false,
              index: false,
              redirect: false,
              setHeaders: cacheControl(HASHED_ASSET_CACHE),
            },
          },
          {
            rootPath: distPath,
            exclude: ['/api/{*path}', '/assets/{*path}'],
            serveStaticOptions: {
              fallthrough: true,
              setHeaders: cacheControl(REVALIDATE_CACHE),
            },
          },
        ),
      ],
    };
  }

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(noStoreUntilServed).forRoutes('assets/{*path}');
  }
}
