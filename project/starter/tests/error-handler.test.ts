
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  withRetry,
  withTimeout,
  ReviewError
} from '../src/utils/error-handler';

describe('Error Handler', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns the result when the operation succeeds', async () => {
    const result = await withRetry(async () => 'success');

    expect(result).toBe('success');
  });

  it('retries a failed operation and succeeds', async () => {
    const operation = vi.fn()
      .mockRejectedValueOnce(new Error('Temporary failure'))
      .mockResolvedValueOnce('recovered');

    const result = await withRetry(operation, {
      maxRetries: 2,
      baseDelay: 1
    });

    expect(result).toBe('recovered');
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it('throws ReviewError after exhausting retries', async () => {
    const operation = vi.fn().mockRejectedValue(
      new Error('Permanent failure')
    );

    await expect(
      withRetry(operation, {
        maxRetries: 2,
        baseDelay: 1
      })
    ).rejects.toBeInstanceOf(ReviewError);

    expect(operation).toHaveBeenCalledTimes(3);
  });

  it('returns the result before timeout', async () => {
    const result = await withTimeout(
      async () => 'completed',
      1000
    );

    expect(result).toBe('completed');
  });

  it('rejects when the operation exceeds the timeout', async () => {
    await expect(
      withTimeout(
        () => new Promise(resolve => setTimeout(resolve, 100)),
        10,
        'Test timeout'
      )
    ).rejects.toThrow('Test timeout');
  });
});
