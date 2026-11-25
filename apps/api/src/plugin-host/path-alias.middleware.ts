import { Logger, type LoggerService } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { getTelemetryMeter } from '@repo/telemetry';
import type { NextFunction, Request, Response } from 'express';

import { day, type PathAliasLookup } from './path-alias-table';

export interface PathAliasHit {
  pluginId: string;
  domain: string;
  method: string;
  from: string;
  status: number;
}

export interface PathAliasDeps {
  now: () => Date;
  recordHit: (hit: PathAliasHit) => void;
  logger: Pick<LoggerService, 'log'>;
}

export function hubPathAliasDeps(): PathAliasDeps {
  // the route attribute is the pattern, never the request path, so the label set is bounded by the entries
  const hits = getTelemetryMeter('brokkr-hub').createCounter('hydraos.path_alias.hits', {
    description:
      'Calls to an old path that a path alias serves, by plugin, domain, method, route pattern and final status',
  });
  return {
    now: () => new Date(),
    recordHit: ({ pluginId, domain, method, from, status }) => {
      hits.add(1, { plugin: pluginId, domain, method, route: from, status });
    },
    logger: new Logger('PathAliases'),
  };
}

// the link target sits between < and >, so a caller segment must not end it or start a second link value
const LINK_TARGET_UNSAFE = /[^A-Za-z0-9._~!$&'()*+=:@/%-]/g;

function linkTarget(path: string): string {
  return path.replace(LINK_TARGET_UNSAFE, (char) => encodeURIComponent(char));
}

export function applyPathAliases(
  app: NestExpressApplication,
  aliases: PathAliasLookup,
  deps: PathAliasDeps = hubPathAliasDeps(),
): void {
  // global middleware on purpose: a path mount strips the prefix around the rewrite
  app.use((req: Request, res: Response, next: NextFunction) => {
    const path = req.path;
    // an absolute-form request target does not start with its path, so the suffix below would be wrong
    const match = req.url.startsWith(path) ? aliases.match(req.method, path) : undefined;
    if (!match) {
      next();
      return;
    }
    const { alias, target } = match;
    const recordHit = (status: number): void => {
      deps.recordHit({
        pluginId: alias.pluginId,
        domain: alias.domain,
        method: alias.method,
        from: alias.from,
        status,
      });
    };

    if (deps.now().getTime() >= alias.endsAt.getTime()) {
      const endDay = day(alias.endsAt);
      recordHit(410);
      // this answer comes before the logging middleware, so the access log has no line for the call
      deps.logger.log(`path alias gone ${alias.method} ${path} from=${alias.from} ended=${endDay}`);
      res.status(410).json({
        statusCode: 410,
        error: 'Gone',
        message: `${alias.method} ${alias.from} ended on ${endDay}. Use ${alias.method} ${alias.to}.`,
      });
      return;
    }

    res.setHeader('Deprecation', `@${Math.floor(alias.deprecatedAt.getTime() / 1000)}`);
    res.setHeader('Sunset', alias.endsAt.toUTCString());
    res.setHeader('Link', `<${linkTarget(target)}>; rel="successor-version"`);
    res.on('finish', () => {
      recordHit(res.statusCode);
    });
    req.url = target + req.url.slice(path.length);
    next();
  });
}
