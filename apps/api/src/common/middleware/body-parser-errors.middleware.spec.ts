import { HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { bodyParserErrorHandler, isBodyParserError } from './body-parser-errors.middleware';

const parserError = (type: string, status: number) =>
  Object.assign(new Error(`internal detail for ${type}`), { type, status, expose: true });

function run(error: unknown) {
  const next = jest.fn();
  bodyParserErrorHandler(error, {} as Request, {} as Response, next);
  return next.mock.calls[0][0] as unknown;
}

describe('bodyParserErrorHandler', () => {
  it.each([
    ['entity.too.large', 413, 413, 'Request body is too large'],
    ['entity.parse.failed', 400, 400, 'Malformed JSON request body'],
    ['encoding.unsupported', 415, 415, 'Unsupported content encoding'],
    ['charset.unsupported', 415, 415, 'Unsupported charset'],
    ['request.aborted', 400, 400, 'Invalid request body'],
  ])('maps %s to a %i HttpException', (type, status, expectedStatus, message) => {
    const result = run(parserError(type, status));
    expect(result).toBeInstanceOf(HttpException);
    expect((result as HttpException).getStatus()).toBe(expectedStatus);
    expect((result as HttpException).message).toBe(message);
  });

  it('passes other errors through unchanged', () => {
    const error = new Error('boom');
    expect(run(error)).toBe(error);
  });
});

describe('isBodyParserError', () => {
  it.each([
    [parserError('entity.too.large', 413), true],
    [Object.assign(new Error('x'), { type: 'x', status: 500 }), false],
    [new Error('no type'), false],
    [null, false],
    ['string', false],
  ])('%p -> %p', (value, expected) => {
    expect(isBodyParserError(value)).toBe(expected);
  });
});
