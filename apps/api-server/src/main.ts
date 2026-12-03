import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import * as cors from 'cors';
import { Request } from 'express';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { loadConfiguration, validateProductionConfiguration } from './config/configuration';

async function bootstrap() {
  const logger = new Logger('QORVYNTARA-ADS-Bootstrap');
  const config = loadConfiguration();
  validateProductionConfiguration(config);

  const app = await NestFactory.create(AppModule);

  // Security headers via Helmet
  app.use(helmet({
    contentSecurityPolicy: false // Allow Swagger UI inline assets
  }));

  // Public web placements must accept publisher-site origins. The ad server
  // validates each WEB app against its verified domain after the browser's
  // non-spoofable Origin header reaches the request handler.
  app.use(cors<Request>((request, callback) => {
    if (request.path === '/api/v1/ad/request') {
      callback(null, {
        origin: true,
        methods: ['POST', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'x-api-key', 'x-admost-app-id', 'x-admost-sdk-version'],
        credentials: false,
      });
      return;
    }

    if (
      request.path === '/api/v1/event/impression' ||
      request.path === '/api/v1/event/video-start' ||
      request.path === '/api/v1/event/video-complete'
    ) {
      callback(null, {
        origin: true,
        methods: ['GET', 'OPTIONS'],
        credentials: false,
      });
      return;
    }

    callback(null, {
      origin: [
        'http://localhost:3000',
        'http://localhost:3001',
        'http://localhost:3002',
        'http://localhost:3003',
        'http://localhost:3004',
        /\.admost\.com$/
      ],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key', 'x-admost-app-id', 'x-admost-sdk-version'],
      credentials: true,
    });
  }));

  // Global Exception & Response Interception
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformInterceptor());

  // Input Validation & DTO Transformation
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
    transformOptions: {
      enableImplicitConversion: true
    }
  }));

  // Swagger OpenAPI 3.0 Documentation
  const swaggerConfig = new DocumentBuilder()
    .setTitle('QORVYNTARA ADS Global Advertising Network API')
    .setDescription('Real-Time Ad Server, Auction Engine, Publisher & Advertiser Management, and Immutable Financial Ledger')
    .setVersion('1.0.0')
    .addBearerAuth()
    .addApiKey({ type: 'apiKey', name: 'x-api-key', in: 'header' }, 'x-api-key')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  await app.listen(config.port);
  logger.log(`=======================================================`);
  logger.log(`🚀 QORVYNTARA ADS API Server is running on port ${config.port}`);
  logger.log(`📚 OpenAPI Documentation: http://localhost:${config.port}/api/docs`);
  logger.log(`🩺 Health Endpoint: http://localhost:${config.port}/health`);
  logger.log(`=======================================================`);
}

bootstrap();
