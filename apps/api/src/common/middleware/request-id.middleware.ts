import { randomUUID } from 'node:crypto';
import { Injectable, NestMiddleware } from '@nestjs/common';
import { TENANT_HEADERS } from '@shapeiro/contracts';
import type { NextFunction, Response } from 'express';
import type { RequestWithContext } from '../types/request-context';

const VALID_REQUEST_ID_PATTERN = /^[a-zA-Z0-9._-]{8,64}$/;

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: RequestWithContext, res: Response, next: NextFunction): void {
    const incoming = req.header(TENANT_HEADERS.REQUEST_ID)?.trim();
    const requestId =
      incoming && VALID_REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();

    req.requestId = requestId;
    res.setHeader(TENANT_HEADERS.REQUEST_ID, requestId);
    next();
  }
}
