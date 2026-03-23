// Model availability cache — avoids hitting /api/tags on every request
const logger = require('./logger');

class ModelCache {
  constructor(ttlMs = 30000) {
    this.ttl = ttlMs; // default 30s
    this.cache = null;
    this.lastFetch = 0;
  }

  /**
   * Get cached Ollama model list, or fetch fresh
   */
  async getOllamaModels(ollamaUrl) {
    const now = Date.now();

    if (this.cache && (now - this.lastFetch) < this.ttl) {
      logger.debug({ age: now - this.lastFetch }, 'Model cache: returning cached models');
      return this.cache;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(`${ollamaUrl}/api/tags`, { signal: controller.signal });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        this.cache = {
          available: true,
          models: (data.models || []).map(m => m.name),
        };
        this.lastFetch = now;
        logger.info({ modelCount: this.cache.models.length }, 'Model cache: refreshed from Ollama');
        return this.cache;
      }
    } catch (err) {
      logger.warn({ error: err.message }, 'Model cache: Ollama unreachable');
    }

    // Ollama down — cache negative result for a shorter period (10s)
    this.cache = { available: false, models: [] };
    this.lastFetch = now - this.ttl + 10000; // re-check in 10s
    return this.cache;
  }

  /**
   * Invalidate cache (e.g. after circuit breaker state change)
   */
  invalidate() {
    this.cache = null;
    this.lastFetch = 0;
  }
}

module.exports = new ModelCache(30000);
