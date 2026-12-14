
/**
 * Sliding-window rate limiter for API requests and token usage.
 */

export interface RateLimiterConfig {
  maxRequestsPerMinute: number;
  maxTokensPerMinute: number;
  maxConcurrent: number;
}

export const DEFAULT_RATE_LIMITS: RateLimiterConfig = {
  maxRequestsPerMinute: 50,
  maxTokensPerMinute: 100000,
  maxConcurrent: 5
};

interface RequestRecord {
  timestamp: number;
  tokens: number;
}

export class RateLimiter {
  private config: RateLimiterConfig;
  private requestHistory: RequestRecord[] = [];
  private activeRequests = 0;
  private waitQueue: Array<() => void> = [];

  constructor(config: Partial<RateLimiterConfig> = {}) {
    this.config = { ...DEFAULT_RATE_LIMITS, ...config };

    if (
      this.config.maxRequestsPerMinute <= 0 ||
      this.config.maxTokensPerMinute <= 0 ||
      this.config.maxConcurrent <= 0
    ) {
      throw new Error('Rate limits must be positive numbers.');
    }
  }

  async acquire(estimatedTokens = 1000): Promise<void> {
    if (!Number.isFinite(estimatedTokens) || estimatedTokens < 0) {
      throw new Error('Estimated tokens must be a non-negative number.');
    }

    if (estimatedTokens > this.config.maxTokensPerMinute) {
      throw new Error('Estimated tokens exceed the per-minute token limit.');
    }

    await this.waitForSlot();

    try {
      await this.waitForRateLimit(estimatedTokens);
      this.activeRequests++;

      this.requestHistory.push({
        timestamp: Date.now(),
        tokens: estimatedTokens
      });
    } catch (error) {
      const next = this.waitQueue.shift();
      if (next) next();
      throw error;
    }
  }

  release(actualTokens?: number): void {
    if (this.activeRequests <= 0) return;

    this.activeRequests--;

    if (actualTokens !== undefined) {
      const lastRequest = this.requestHistory[this.requestHistory.length - 1];
      if (lastRequest) {
        lastRequest.tokens = Math.max(0, actualTokens);
      }
    }

    const next = this.waitQueue.shift();
    if (next) next();
  }

  getStatus(): {
    activeRequests: number;
    requestsInWindow: number;
    tokensInWindow: number;
    availableRequests: number;
    availableTokens: number;
  } {
    this.pruneOldRecords();

    const requestsInWindow = this.requestHistory.length;
    const tokensInWindow = this.requestHistory.reduce(
      (sum, record) => sum + record.tokens,
      0
    );

    return {
      activeRequests: this.activeRequests,
      requestsInWindow,
      tokensInWindow,
      availableRequests: Math.max(
        0,
        this.config.maxRequestsPerMinute - requestsInWindow
      ),
      availableTokens: Math.max(
        0,
        this.config.maxTokensPerMinute - tokensInWindow
      )
    };
  }

  canProceed(estimatedTokens = 1000): boolean {
    this.pruneOldRecords();

    const tokensInWindow = this.requestHistory.reduce(
      (sum, record) => sum + record.tokens,
      0
    );

    return (
      this.activeRequests < this.config.maxConcurrent &&
      this.requestHistory.length < this.config.maxRequestsPerMinute &&
      tokensInWindow + estimatedTokens <= this.config.maxTokensPerMinute
    );
  }

  private async waitForSlot(): Promise<void> {
    while (this.activeRequests >= this.config.maxConcurrent) {
      await new Promise<void>(resolve => {
        this.waitQueue.push(resolve);
      });
    }
  }

  private async waitForRateLimit(estimatedTokens: number): Promise<void> {
    while (true) {
      this.pruneOldRecords();

      const requests = this.requestHistory.length;
      const tokens = this.requestHistory.reduce(
        (sum, record) => sum + record.tokens,
        0
      );

      if (
        requests < this.config.maxRequestsPerMinute &&
        tokens + estimatedTokens <= this.config.maxTokensPerMinute
      ) {
        return;
      }

      if (this.requestHistory.length === 0) {
        throw new Error('Unable to satisfy the configured rate limit.');
      }

      const oldest = this.requestHistory[0];

      if (!oldest) return;

      const expiration = oldest.timestamp + 60000;
      const waitTime = Math.min(
        5000,
        Math.max(100, expiration - Date.now() + 100)
      );

      await new Promise(resolve => setTimeout(resolve, waitTime));
    }
  }

  private pruneOldRecords(): void {
    const cutoff = Date.now() - 60000;

    this.requestHistory = this.requestHistory.filter(
      record => record.timestamp > cutoff
    );
  }
}

export async function withRateLimit<T>(
  rateLimiter: RateLimiter,
  fn: () => Promise<T>,
  estimatedTokens = 1000
): Promise<T> {
  await rateLimiter.acquire(estimatedTokens);

  try {
    return await fn();
  } finally {
    rateLimiter.release();
  }
}

export const globalRateLimiter = new RateLimiter();
