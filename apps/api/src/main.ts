import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import {
  ASSESSMENT_PHOTO_MAX_BYTES, ASSESSMENT_PHOTO_TYPES, BRAND_IMAGE_MAX_BYTES, BRAND_IMAGE_TYPES, EXERCISE_MEDIA_MAX_BYTES,
  EXERCISE_MEDIA_TYPES, PRODUCT_NAME, TENANT_HEADERS,
  CERTIFICATE_MAX_BYTES, CERTIFICATE_TYPES, WA_UPLOAD_MAX_BYTES, WA_UPLOAD_TYPES,
} from '@shapeiro/contracts';
import cookieParser from 'cookie-parser';
import { json, raw, urlencoded } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { assertProductionEnv } from './common/config/production-env';
import { REFRESH_TOKEN_COOKIE_NAME } from './modules/auth/auth.constants';

export function resolveTrustProxyConfig(raw: string | undefined): boolean | number | string | undefined {
  if (!raw) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'false' || trimmed === '0') {
    return false;
  }
  if (trimmed.toLowerCase() === 'true') {
    return 1;
  }
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  return trimmed;
}

export function parseAndValidateCorsOrigins(raw: string | undefined): string[] {
  const origins = (raw || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length === 0 || origins.includes('*')) {
    throw new Error(
      'Configuração CORS insegura: CORS_ORIGINS não pode ser vazio nem conter "*" quando credentials=true.',
    );
  }

  return origins;
}

export function configureApp(app: NestExpressApplication): void {
  app.disable('x-powered-by');

  const trustProxy = resolveTrustProxyConfig(process.env.TRUST_PROXY);
  if (trustProxy !== undefined) {
    app.set('trust proxy', trustProxy);
  }

  const isProduction = process.env.NODE_ENV === 'production';

  app.use(
    helmet({
      contentSecurityPolicy: isProduction
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'"],
              styleSrc: ["'self'"],
              imgSrc: ["'self'", 'data:'],
              objectSrc: ["'none'"],
              frameAncestors: ["'none'"],
            },
          }
        : {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'", "'unsafe-inline'"],
              styleSrc: ["'self'", "'unsafe-inline'"],
              imgSrc: ["'self'", 'data:'],
              objectSrc: ["'none'"],
              frameAncestors: ["'none'"],
            },
          },
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.use(cookieParser());
  const apiPrefix = process.env.API_PREFIX || 'api/v1';
  // Planilha de alunos: milhares de linhas, só nesta rota.
  app.use(`/${apiPrefix.replace(/^\/+|\/+$/g, '')}/members/import`, json({ limit: '8mb' }));
  app.use(json({ limit: '1mb' }));
  app.use(urlencoded({ extended: true, limit: '1mb' }));
  // Envio de imagem/GIF/vídeo de exercício: o arquivo vai cru no corpo, só nesta rota.
  app.use(`/${apiPrefix.replace(/^\/+|\/+$/g, '')}/exercises`, raw({
    type: Object.keys(EXERCISE_MEDIA_TYPES),
    limit: Math.max(...Object.values(EXERCISE_MEDIA_MAX_BYTES)) + 1024,
  }));
  // Fotos da avaliação física: só imagem, só nesta rota.
  app.use(`/${apiPrefix.replace(/^\/+|\/+$/g, '')}/assessments`, raw({
    type: [...ASSESSMENT_PHOTO_TYPES],
    limit: ASSESSMENT_PHOTO_MAX_BYTES + 1024,
  }));
  // Foto ou PDF que a equipe manda no WhatsApp: arquivo cru, só nesta rota.
  app.use(`/${apiPrefix.replace(/^\/+|\/+$/g, '')}/whatsapp`, raw({ type: [...WA_UPLOAD_TYPES], limit: WA_UPLOAD_MAX_BYTES + 1024 }));
  // Atestado médico: foto ou PDF cru, do app do aluno e da ficha na recepção.
  for (const path of ['member-app/certificate', 'members']) {
    app.use(`/${apiPrefix.replace(/^\/+|\/+$/g, '')}/${path}`, raw({ type: [...CERTIFICATE_TYPES], limit: CERTIFICATE_MAX_BYTES + 1024 }));
  }
  // Logo e ícone da academia: só imagem, só nesta rota.
  app.use(`/${apiPrefix.replace(/^\/+|\/+$/g, '')}/organization/brand-images`, raw({ type: [...BRAND_IMAGE_TYPES], limit: BRAND_IMAGE_MAX_BYTES + 1024 }));
  app.setGlobalPrefix(apiPrefix);

  const corsOrigins = parseAndValidateCorsOrigins(process.env.CORS_ORIGINS);

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'X-CSRF-Token',
      TENANT_HEADERS.UNIT_ID,
      TENANT_HEADERS.REQUEST_ID,
      TENANT_HEADERS.IDEMPOTENCY_KEY,
    ],
  });

  app.enableShutdownHooks();

  if (!isProduction || process.env.ENABLE_SWAGGER === 'true') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle(`${PRODUCT_NAME} API`)
      .setDescription(
        `API do ${PRODUCT_NAME}: sistema de gestão para academias`,
      )
      .setVersion('1.0.0')
      .addBearerAuth()
      .addCookieAuth(REFRESH_TOKEN_COOKIE_NAME)
      .addApiKey(
        {
          type: 'apiKey',
          name: TENANT_HEADERS.UNIT_ID,
          in: 'header',
          description: 'ID opcional da unidade ativa validado contra a organização do usuário',
        },
        TENANT_HEADERS.UNIT_ID,
      )
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }
}

async function bootstrap() {
  assertProductionEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);

  const port = Number(process.env.API_PORT || 3001);
  const host = process.env.API_HOST || '0.0.0.0';
  await app.listen(port, host);
}

if (require.main === module) {
  bootstrap().catch((error: unknown) => {
    // Configuração errada é o erro mais comum na instalação: mensagem clara, sem rastro técnico.
    console.error(error instanceof Error && error.message.startsWith('Configuração de produção') ? error.message : error);
    process.exit(1);
  });
}
