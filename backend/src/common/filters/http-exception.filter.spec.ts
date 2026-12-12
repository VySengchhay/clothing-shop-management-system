import { ArgumentsHost, BadRequestException, HttpStatus, NotFoundException } from '@nestjs/common';
import { AppError } from '../errors/app-error.js';
import { HttpExceptionFilter } from './http-exception.filter.js';

function mockHost(requestId = 'req-1') {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ requestId, method: 'GET', originalUrl: '/x' }),
      getResponse: () => ({ status }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('HttpExceptionFilter', () => {
  const filter = new HttpExceptionFilter();

  it('keeps the code and details of an AppError', () => {
    const { host, status, json } = mockHost();
    filter.catch(
      new AppError('INSUFFICIENT_STOCK', 'Only 3 left', HttpStatus.CONFLICT, { available: 3 }),
      host,
    );
    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      error: { code: 'INSUFFICIENT_STOCK', message: 'Only 3 left', details: { available: 3 } },
      requestId: 'req-1',
    });
  });

  it('maps a Nest HttpException status to a default code', () => {
    const { host, status, json } = mockHost();
    filter.catch(new NotFoundException('Product not found'), host);
    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({
      error: { code: 'NOT_FOUND', message: 'Product not found' },
      requestId: 'req-1',
    });
  });

  it('puts a list of validation messages into details', () => {
    const { host, json } = mockHost();
    filter.catch(new BadRequestException(['price must be > 0']), host);
    expect(json.mock.calls[0][0].error).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: ['price must be > 0'],
    });
  });

  it('hides internal details of unexpected errors', () => {
    const { host, status, json } = mockHost();
    vi.spyOn(filter['logger'], 'error').mockImplementation(() => undefined);
    filter.catch(new Error('connection string leaked here'), host);
    expect(status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(json.mock.calls[0][0])).not.toContain('leaked');
  });
});
