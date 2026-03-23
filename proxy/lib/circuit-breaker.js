// Circuit breaker — auto-switches to HuggingFace when Ollama fails repeatedly
const logger = require('./logger');

class CircuitBreaker {
  constructor(options = {}) {
    this.failureThreshold = options.failureThreshold || 3;
    this.resetTimeout = options.resetTimeout || 60000; // 60s
    this.failureCount = 0;
    this.state = 'CLOSED'; // CLOSED = healthy, OPEN = broken, HALF_OPEN = testing
    this.lastFailureTime = null;
    this.nextAttempt = null;
  }

  /**
   * Check if the circuit allows requests through
   */
  isOpen() {
    if (this.state === 'CLOSED') return false;

    if (this.state === 'OPEN' && Date.now() >= this.nextAttempt) {
      this.state = 'HALF_OPEN';
      logger.info({ state: 'HALF_OPEN' }, 'Circuit breaker: testing Ollama connection');
      return false; // allow one test request through
    }

    return this.state === 'OPEN';
  }

  /**
   * Record a successful request — resets the circuit
   */
  recordSuccess() {
    if (this.state !== 'CLOSED') {
      logger.info({ state: 'CLOSED', previousFailures: this.failureCount },
        'Circuit breaker: Ollama recovered');
    }
    this.failureCount = 0;
    this.state = 'CLOSED';
    this.lastFailureTime = null;
    this.nextAttempt = null;
  }

  /**
   * Record a failed request — may trip the circuit
   */
  recordFailure(error) {
    this.failureCount++;
    this.lastFailureTime = Date.now();

    logger.warn({
      failureCount: this.failureCount,
      threshold: this.failureThreshold,
      error: error?.message,
    }, 'Circuit breaker: Ollama failure recorded');

    if (this.failureCount >= this.failureThreshold) {
      this.state = 'OPEN';
      this.nextAttempt = Date.now() + this.resetTimeout;
      logger.error({
        state: 'OPEN',
        retryAt: new Date(this.nextAttempt).toISOString(),
      }, `Circuit breaker: OPEN — falling back to HuggingFace for ${this.resetTimeout / 1000}s`);
    }
  }

  /**
   * Get current status for /api/health
   */
  getStatus() {
    return {
      state: this.state,
      failureCount: this.failureCount,
      nextAttempt: this.nextAttempt ? new Date(this.nextAttempt).toISOString() : null,
    };
  }
}

// Singleton instance
module.exports = new CircuitBreaker({
  failureThreshold: 3,
  resetTimeout: 60000, // retry Ollama after 60s
});
