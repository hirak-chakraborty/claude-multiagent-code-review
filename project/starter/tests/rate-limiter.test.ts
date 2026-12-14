
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RateLimiter, withRateLimit } from '../src/utils/rate-limiter';

describe('RateLimiter', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('allows requests within configured limits', async () => {
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 5,
      maxTokensPerMinute: 50000,
      maxConcurrent: 2
    });

    await limiter.acquire(1000);

    expect(limiter.getStatus().requestsInWindow).toBe(1);
    expect(limiter.getStatus().tokensInWindow).toBe(1000);

    limiter.release();
  });

  it('rejects a request larger than the token limit', async () => {
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 5,
      maxTokensPerMinute: 10000,
      maxConcurrent: 2
    });

    await expect(limiter.acquire(15000)).rejects.toThrow(
      'Estimated tokens exceed the per-minute token limit.'
    );
  });

  it('tracks concurrent requests', async () => {
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 5,
      maxTokensPerMinute: 50000,
      maxConcurrent: 2
    });

    await limiter.acquire(500);
    await limiter.acquire(500);

    expect(limiter.getStatus().activeRequests).toBe(2);

    limiter.release();
    limiter.release();

    expect(limiter.getStatus().activeRequests).toBe(0);
  });

  it('removes records outside the 60-second window', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T10:00:00.000Z'));

    const limiter = new RateLimiter({
      maxRequestsPerMinute: 5,
      maxTokensPerMinute: 50000,
      maxConcurrent: 2
    });

    await limiter.acquire(1000);
    limiter.release();

    expect(limiter.getStatus().requestsInWindow).toBe(1);

    vi.advanceTimersByTime(61000);

    expect(limiter.getStatus().requestsInWindow).toBe(0);
    expect(limiter.getStatus().tokensInWindow).toBe(0);
  });

  it('releases the request slot when the operation fails', async () => {
    const limiter = new RateLimiter();

    await expect(
      withRateLimit(limiter, async () => {
        throw new Error('Test failure');
      })
    ).rejects.toThrow('Test failure');

    expect(limiter.getStatus().activeRequests).toBe(0);
  });

  it('executes successful operations through the rate limiter', async () => {
    const limiter = new RateLimiter();

    const result = await withRateLimit(
      limiter,
      async () => 'review completed',
      500
    );

    expect(result).toBe('review completed');
    expect(limiter.getStatus().activeRequests).toBe(0);
    expect(limiter.getStatus().requestsInWindow).toBe(1);
  });

  it('waits when the concurrent request limit is reached', async () => {
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 10,
      maxTokensPerMinute: 50000,
      maxConcurrent: 1
    });

    await limiter.acquire(1000);

    expect(limiter.getStatus().activeRequests).toBe(1);

    let secondRequestCompleted = false;

    const secondRequest = limiter.acquire(1000).then(() => {
      secondRequestCompleted = true;
    });

    await Promise.resolve();

    expect(secondRequestCompleted).toBe(false);
    expect(limiter.getStatus().activeRequests).toBe(1);

    limiter.release();
    await secondRequest;

    expect(secondRequestCompleted).toBe(true);
    expect(limiter.getStatus().activeRequests).toBe(1);

    limiter.release();

    expect(limiter.getStatus().activeRequests).toBe(0);
  });

  it('waits until the per-minute request limit becomes available', async () => {
    vi.useFakeTimers();
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 1,
      maxTokensPerMinute: 50000,
      maxConcurrent: 2
    });

    await limiter.acquire(1000);
    limiter.release();

    let completed = false;
    const waiting = limiter.acquire(1000).then(() => {
      completed = true;
    });

    await Promise.resolve();
    expect(completed).toBe(false);

    await vi.advanceTimersByTimeAsync(61000);
    await waiting;

    expect(completed).toBe(true);
    limiter.release();
  });

  it('waits until the per-minute token limit becomes available', async () => {
    vi.useFakeTimers();
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 5,
      maxTokensPerMinute: 1000,
      maxConcurrent: 2
    });

    await limiter.acquire(1000);
    limiter.release();

    let completed = false;
    const waiting = limiter.acquire(500).then(() => {
      completed = true;
    });

    await Promise.resolve();
    expect(completed).toBe(false);

    await vi.advanceTimersByTimeAsync(61000);
    await waiting;

    expect(completed).toBe(true);
    limiter.release();
  });
});
