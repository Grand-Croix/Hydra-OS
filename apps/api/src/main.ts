// Must be first: @hydrahost/plugins-config gates plugins at module-load time, so env vars must exist before it loads.
import 'dotenv/config';

// Must init after dotenv (OTEL_* env) and before plugins-config/@nestjs/core — require-patch instrumentation only covers modules loaded after it; guarded by telemetry-import-order.spec.ts.
import './telemetry/init';

import pluginsConfig, { ContractBindingError } from '@hydrahost/plugins-config';
import { NestFactory } from '@nestjs/core';
import { assertSsoVerificationLabel } from '@repo/sso';
import { assertSandboxEnvSafe, describeSandbox } from '@repo/utils';

import { Transport } from '@nestjs/microservices';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { resolveTrustProxyConfig, trustProxyBootWarning } from '@repo/utils/trust-proxy';
import express from 'express';
import helmet from 'helmet';
import { blockUnsupportedMethods } from './common/block-unsupported-methods.middleware';
import { bodyParserErrorHandler } from './common/body-parser-error-handler.middleware';
import { enableGracefulShutdown } from './common/bootstrap/graceful-shutdown';
import { bootstrapInstanceOperator } from './common/bootstrap/operator-bootstrap';
import { seedBypassUser } from './common/bootstrap/seed-bypass-user';
import { seedRbac } from './common/bootstrap/seed-rbac';
import { seedSandbox } from './common/bootstrap/seed-sandbox';
import { seedSsoProviders } from './common/bootstrap/seed-sso-provider';
import { applyContentSecurityPolicy } from './common/content-security-policy';
import { registerApiDocs } from './common/docs-setup';
import { GateUnavailableErrorFilter } from './common/errors/gate-unavailable-error.filter';
import { HttpExceptionFilter } from './common/errors/http-exception.filter';
import { LifecycleGateRejectionFilter } from './common/errors/lifecycle-gate-rejection.filter';
import { PrismaKnownRequestExceptionFilter } from './common/errors/prisma-known-request-exception.filter';
import { RecordNotFoundExceptionFilter } from './common/errors/record-not-found-exception.filter';
import { RecordParseExceptionFilter } from './common/errors/record-parse-exception.filter';
import { TenantContextRequiredExceptionFilter } from './common/errors/tenant-context-required-exception.filter';
import { assertAuthBypassEnvSafe, describeAuthBypass, resolveAuthBypassPolicy } from './common/local-simulation';
import { applyPluginDocuments, collectPluginDocuments } from './common/plugin-documents';
import { useExtendedQueryParser } from './common/query-parser';
import { createRedisTransportConnectionConfig } from './common/redis/redis.config';
import { composeHubModule } from './hub-module';
import { getLogLevels } from './logger/log-levels';
import { WEB_DIST_DIR } from './web-dist-dir';

async function bootstrap() {
  try {
    const documents = collectPluginDocuments(pluginsConfig, {
      webDistDir: process.env.NODE_ENV === 'production' ? WEB_DIST_DIR : undefined,
    });
    assertAuthBypassEnvSafe();
    describeAuthBypass(resolveAuthBypassPolicy()).forEach((line) => console.warn(line));
    assertSandboxEnvSafe(process.env);
    assertSsoVerificationLabel(process.env);
    describeSandbox(process.env).forEach((line) => console.warn(line));
    const hubModule = await composeHubModule({ applyPluginMigrations: true });
    const app = await NestFactory.create<NestExpressApplication>(hubModule, {
      logger: getLogLevels(),
      bodyParser: false,
    });

    // Off unless TRUST_PROXY is set — trusting x-forwarded-for by default would let a client spoof `req.ip`, which feeds the rate limiter.
    app.set('trust proxy', resolveTrustProxyConfig(process.env).setting);
    const trustProxyWarning = trustProxyBootWarning(process.env);
    if (trustProxyWarning !== null) console.warn(trustProxyWarning);
    useExtendedQueryParser(app);

    // Helmet must be first so even 405/413 error responses carry security headers; CSP is handled separately below (Redoc/Swagger need a relaxed policy).
    app.use(
      helmet({
        contentSecurityPolicy: false,
        xFrameOptions: { action: 'deny' },
        strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true, preload: true },
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      }),
    );

    app.use((_req, res, next) => {
      res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
      next();
    });

    applyPluginDocuments(app, documents);

    // Block TRACE/TRACK before body parsing so no body memory is allocated.
    app.use(blockUnsupportedMethods);

    // Must be registered before the global 1MB parser; PhoneHomeGuard-gated, 50MB covers hardware diagnostic dumps.
    app.use('/api/v1/bmc/diagnostics', express.json({ limit: '50mb' }));

    app.use(express.json({ limit: '1mb' }));
    app.use(express.urlencoded({ limit: '1mb', extended: true }));

    app.use(bodyParserErrorHandler);

    app.useGlobalFilters(
      new TenantContextRequiredExceptionFilter(),
      new RecordNotFoundExceptionFilter(),
      new RecordParseExceptionFilter(),
      new PrismaKnownRequestExceptionFilter(),
      new LifecycleGateRejectionFilter(),
      new GateUnavailableErrorFilter(),
      new HttpExceptionFilter(),
    );

    // A plain-http origin (the hub on the mesh with no public route) must not upgrade its own assets to https.
    const upgradeInsecureRequests = !process.env.BASE_URL?.trim().startsWith('http://');
    applyContentSecurityPolicy(app, { entries: pluginsConfig, documents, upgradeInsecureRequests });

    await registerApiDocs(app);

    const redisTransportConfig = createRedisTransportConnectionConfig({
      redisUrl: process.env.REDIS_URL,
      redisCaCert: process.env.REDIS_CA_CERT,
      nodeTlsRejectUnauthorized: process.env.NODE_TLS_REJECT_UNAUTHORIZED,
    });
    app.connectMicroservice({
      transport: Transport.REDIS,
      options: {
        host: redisTransportConfig.host,
        port: redisTransportConfig.port,
        ...(redisTransportConfig.username ? { username: redisTransportConfig.username } : {}),
        ...(redisTransportConfig.password ? { password: redisTransportConfig.password } : {}),
        ...(redisTransportConfig.tls ? { tls: redisTransportConfig.tls } : {}),
        retryAttempts: 5,
        retryDelay: 3000,
      },
    });

    await app.startAllMicroservices();

    const baseUrl = process.env.BASE_URL?.trim();
    if (process.env.NODE_ENV === 'production' && !baseUrl) {
      throw new Error('BASE_URL must be set in production (it is the CORS origin).');
    }

    app.enableCors({
      origin: baseUrl || 'http://localhost:5173',
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
      // Without this the SPA cannot read the event-log export's truncation signal cross-origin.
      exposedHeaders: ['Content-Disposition', 'X-Event-Log-Truncated'],
    });
    enableGracefulShutdown(app);

    await seedRbac(app);
    await bootstrapInstanceOperator(app);
    await seedSandbox(app);
    await seedBypassUser(app, { authClientToken: 'AUTH_CLIENT', rehashCredential: true });
    await seedSsoProviders(app);

    const port = Number(process.env.HUB_PORT) || 3000;
    await app.listen(port);
    console.log(`Server is running on port ${port}`);
  } catch (error) {
    // a binding error is operator input whose message holds every fix, and a stack hides it
    console.error(error instanceof ContractBindingError ? error.message : error);
    process.exit(1);
  }
}

void bootstrap();
