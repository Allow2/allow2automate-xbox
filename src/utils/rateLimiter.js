/**
 * Rate Limiter using Token Bucket Algorithm
 * Implements Xbox Live API rate limits: 10 req/15s and 30 req/5min
 */

export class RateLimiter {
  /**
   * @param {Object} config - Rate limit configuration
   * @param {Object} config.burst - Burst limit (10 req/15s)
   * @param {Object} config.sustained - Sustained limit (30 req/5min)
   */
  constructor({ burst, sustained }) {
    this.burst = {
      requests: burst.requests,
      window: burst.window,
      tokens: burst.requests,
      lastRefill: Date.now()
    };

    this.sustained = {
      requests: sustained.requests,
      window: sustained.window,
      tokens: sustained.requests,
      lastRefill: Date.now()
    };

    this.queue = [];
  }

  /**
   * Refill tokens based on elapsed time
   */
  refill() {
    const now = Date.now();

    // Refill burst tokens
    const burstElapsed = now - this.burst.lastRefill;
    if (burstElapsed >= this.burst.window) {
      this.burst.tokens = this.burst.requests;
      this.burst.lastRefill = now;
    }

    // Refill sustained tokens
    const sustainedElapsed = now - this.sustained.lastRefill;
    if (sustainedElapsed >= this.sustained.window) {
      this.sustained.tokens = this.sustained.requests;
      this.sustained.lastRefill = now;
    }
  }

  /**
   * Wait until rate limit allows request
   * @returns {Promise<void>} Resolves when request can proceed
   */
  async wait() {
    return new Promise((resolve) => {
      const tryAcquire = () => {
        this.refill();

        if (this.burst.tokens > 0 && this.sustained.tokens > 0) {
          this.burst.tokens--;
          this.sustained.tokens--;
          resolve();
        } else {
          // Calculate wait time
          const burstWait = this.burst.tokens === 0
            ? this.burst.window - (Date.now() - this.burst.lastRefill)
            : 0;
          const sustainedWait = this.sustained.tokens === 0
            ? this.sustained.window - (Date.now() - this.sustained.lastRefill)
            : 0;

          const waitTime = Math.max(burstWait, sustainedWait, 100);
          setTimeout(tryAcquire, waitTime);
        }
      };

      tryAcquire();
    });
  }

  /**
   * Check if request can proceed without waiting
   * @returns {boolean} True if tokens available
   */
  canProceed() {
    this.refill();
    return this.burst.tokens > 0 && this.sustained.tokens > 0;
  }

  /**
   * Reset rate limiter
   */
  reset() {
    this.burst.tokens = this.burst.requests;
    this.burst.lastRefill = Date.now();
    this.sustained.tokens = this.sustained.requests;
    this.sustained.lastRefill = Date.now();
  }
}
