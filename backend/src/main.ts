import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Server } from 'node:http';
import { AppModule } from './app.module.js';
import { API_PREFIX, configureApp } from './app.setup.js';
import { AppLogger } from './common/logging/app-logger.js';
import type { Env } from './config/env.schema.js';

async function bootstrap(): Promise<void> {
  const json = process.env.LOG_JSON === 'true';
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    logger: new AppLogger({
      json, // one JSON object per line in production (easy to read in Google Cloud Logging)
      colors: !json,
      redact: ['authorization', 'cookie', 'token', 'refreshToken', 'accessToken', 'secret'],
    }),
  });

  configureApp(app);
  app.enableShutdownHooks();

  // Keep idle connections open longer than the GCP load balancer (600 s by default for HTTP(S) LB backends),
  // otherwise it may reuse a connection Node already closed and answer 502.
  const server = app.getHttpServer() as Server;
  server.keepAliveTimeout = 620_000;
  server.headersTimeout = 621_000;

  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const port = config.get('PORT', { infer: true });
  await app.listen(port, '0.0.0.0');

  const logger = new Logger('Bootstrap');
  logger.log(
    `API listening on port ${port} (prefix /${API_PREFIX}), version ${process.env.GIT_SHA ?? 'dev'}`,
  );
  if (config.get('SWAGGER_ENABLED', { infer: true })) {
    logger.log(`Swagger UI at ${config.get('APP_URL', { infer: true })}/docs`);
  }
}

await bootstrap();
