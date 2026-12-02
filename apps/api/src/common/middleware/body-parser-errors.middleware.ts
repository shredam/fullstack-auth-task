import {
  BadRequestException,
  HttpException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

interface BodyParserError {
  type: string;
  status: number;
}

/** Client-safe replacements, keyed by body-parser's error `type`. */
const BODY_PARSER_ERRORS: Record<string, () => HttpException> = {
  'entity.parse.failed': () => new BadRequestException('Malformed JSON request body'),
  'entity.too.large': () => new PayloadTooLargeException('Request body is too large'),
  'encoding.unsupported': () => new UnsupportedMediaTypeException('Unsupported content encoding'),
  'charset.unsupported': () => new UnsupportedMediaTypeException('Unsupported charset'),
};

export function isBodyParserError(error: unknown): error is BodyParserError {
  if (typeof error !== 'object' || error === null) return false;
  const { type, status } = error as Partial<Record<keyof BodyParserError, unknown>>;
  return typeof type === 'string' && typeof status === 'number' && status >= 400 && status < 500;
}

/**
 * Express error middleware placed right after the body parsers. It turns their errors into
 * HttpExceptions with generic messages, so the global filter answers 413 (not 500) for an
 * oversized body and never echoes parser internals for malformed JSON.
 */
export function bodyParserErrorHandler(
  error: unknown,
  _req: Request,
  _res: Response,
  next: NextFunction,
): void {
  if (!isBodyParserError(error)) return next(error);
  const toHttpException = BODY_PARSER_ERRORS[error.type];
  next(
    toHttpException ? toHttpException() : new HttpException('Invalid request body', error.status),
  );
}
