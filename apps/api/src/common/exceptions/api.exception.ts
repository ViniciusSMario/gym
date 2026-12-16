import { HttpException, HttpStatus } from '@nestjs/common';
import type { ApiErrorCode, FieldError } from '@shapeiro/contracts';

export class ApiException extends HttpException {
  readonly code: ApiErrorCode;
  readonly details?: FieldError[];

  constructor(
    statusCode: HttpStatus,
    code: ApiErrorCode,
    message: string,
    details?: FieldError[],
  ) {
    super({ code, message, details }, statusCode);
    this.code = code;
    this.details = details;
  }
}
