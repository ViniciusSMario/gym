import { randomUUID } from 'node:crypto';
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import {
  ApiErrorCode,
  createApiErrorEnvelope,
  FieldError,
  TENANT_HEADERS,
} from '@shapeiro/contracts';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { ApiException } from '../exceptions/api.exception';
import { formatZodErrors } from '../pipes/zod-validation.pipe';
import type { RequestWithContext } from '../types/request-context';
import { redactSensitiveData } from '../utils/redact';

interface PrismaLikeError {
  code?: string;
  meta?: Record<string, unknown>;
}

function mapStatusToErrorCode(statusCode: number): ApiErrorCode {
  switch (statusCode) {
    case HttpStatus.BAD_REQUEST:
      return 'VALIDATION_ERROR';
    case HttpStatus.UNAUTHORIZED:
      return 'UNAUTHORIZED';
    case HttpStatus.FORBIDDEN:
      return 'FORBIDDEN';
    case HttpStatus.NOT_FOUND:
      return 'NOT_FOUND';
    case HttpStatus.CONFLICT:
      return 'CONFLICT';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'RATE_LIMITED';
    case HttpStatus.SERVICE_UNAVAILABLE:
      return 'SERVICE_UNAVAILABLE';
    default:
      return 'INTERNAL_ERROR';
  }
}

function isPrismaKnownError(exception: unknown): exception is PrismaLikeError {
  return (
    typeof exception === 'object' &&
    exception !== null &&
    'code' in exception &&
    typeof (exception as PrismaLikeError).code === 'string' &&
    /^P\d{4}$/.test((exception as PrismaLikeError).code!)
  );
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<RequestWithContext>();
    const response = ctx.getResponse<Response>();

    const requestId =
      request.requestId ||
      request.header?.(TENANT_HEADERS.REQUEST_ID) ||
      randomUUID();
    const path = request.originalUrl || request.url || '/';

    let statusCode: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ApiErrorCode = 'INTERNAL_ERROR';
    let message = 'Erro interno inesperado. Tente novamente mais tarde.';
    let details: FieldError[] | undefined;

    if (exception instanceof ApiException) {
      statusCode = exception.getStatus();
      code = exception.code;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof ThrottlerException) {
      statusCode = HttpStatus.TOO_MANY_REQUESTS;
      code = 'RATE_LIMITED';
      message = 'Limite de requisições excedido. Aguarde antes de tentar novamente.';
      if (!response.getHeader('Retry-After')) {
        response.setHeader('Retry-After', '60');
      }
    } else if (exception instanceof ZodError) {
      statusCode = HttpStatus.BAD_REQUEST;
      code = 'VALIDATION_ERROR';
      message = 'Confira os campos destacados.';
      details = formatZodErrors(exception);
    } else if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      code = mapStatusToErrorCode(statusCode);
      const exceptionResponse = exception.getResponse();
      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
      } else if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        const resObj = exceptionResponse as Record<string, unknown>;
        if (typeof resObj.message === 'string') {
          message = resObj.message;
        } else if (Array.isArray(resObj.message) && resObj.message.length > 0) {
          message = String(resObj.message[0]);
        }
      }
    } else if (isPrismaKnownError(exception)) {
      if (exception.code === 'P2002') {
        statusCode = HttpStatus.CONFLICT;
        code = 'CONFLICT';
        message = 'Já existe um registro com os mesmos dados únicos nesta organização.';
      } else if (exception.code === 'P2025') {
        statusCode = HttpStatus.NOT_FOUND;
        code = 'NOT_FOUND';
        message = 'Registro não encontrado.';
      } else {
        statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
        code = 'INTERNAL_ERROR';
        message = 'Erro ao processar operação no banco de dados.';
      }
    } else {
      statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
      code = 'INTERNAL_ERROR';
      message = 'Erro interno inesperado. Tente novamente mais tarde.';
    }

    if (statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      const safeLog = redactSensitiveData({
        requestId,
        path,
        method: request.method,
        errorName: exception instanceof Error ? exception.name : 'UnknownError',
        errorMessage: exception instanceof Error ? exception.message : String(exception),
      });
      this.logger.error(JSON.stringify(safeLog));
    }

    const envelope = createApiErrorEnvelope({
      code,
      message,
      statusCode,
      requestId,
      path,
      ...(details && details.length > 0 ? { details } : {}),
    });

    response.setHeader(TENANT_HEADERS.REQUEST_ID, requestId);
    response.status(statusCode).json(envelope);
  }
}
