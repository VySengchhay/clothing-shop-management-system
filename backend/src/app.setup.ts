import { StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { requestIdMiddleware } from './common/http/request-id.middleware.js';
import type { Env } from './config/env.schema.js';

export const API_PREFIX = 'api/v1';

/**
 * Everything that configures the HTTP app. Shared by main.ts and the e2e tests,
 * so tests run against the same setup as production.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(cookieParser());

  // Behind the GCP load balancer: req.ip is the client's IP, req.protocol is https.
  const hops = config.get('TRUST_PROXY_HOPS', { infer: true });
  if (hops > 0) {
    app.set('trust proxy', hops);
  }

  app.enableCors({
    origin: config.get('CORS_ORIGINS', { infer: true }),
    credentials: true, // refresh-token cookie
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
  });

  app.setGlobalPrefix(API_PREFIX, { exclude: ['health', 'ready'] });
  app.useBodyParser('json', { limit: '200kb' });
  app.useGlobalPipes(new StandardSchemaValidationPipe());

  if (config.get('SWAGGER_ENABLED', { infer: true })) {
    const document = new DocumentBuilder()
      .setTitle('Clothing Shop API')
      .setDescription('Online store, POS and admin API. See docs/API_CONVENTIONS.md.')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, document), {
      jsonDocumentUrl: 'docs/json',
    });
  }
}
