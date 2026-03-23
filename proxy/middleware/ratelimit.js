// Per-IP rate limiting — ironic given LLM10 (Unbounded Consumption)
const logger = require('../lib/logger');

const requestCounts = new Map();

const WINDOW_MS = 60 * 1000; // 1 minute
const MAX_REQUESTS = 30; // per window per IP

function ratelimit(req, res, next) {
  // Only rate-limit chat endpoint
  if (req.path !== '/api/chat') return next();

  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim()
    || req.ip
    || req.connection.remoteAddress
    || 'unknown';
  const now = Date.now();
  const record = requestCounts.get(ip);

  if (!record || now - record.windowStart > WINDOW_MS) {
    requestCounts.set(ip, { windowStart: now, count: 1 });
    return next();
  }

  record.count++;

  if (record.count > MAX_REQUESTS) {
    const retryAfter = Math.ceil((record.windowStart + WINDOW_MS - now) / 1000);
    logger.warn({ ip, count: record.count, retryAfter }, 'Rate limit exceeded');
    return res.status(429).json({
      error: `Rate limit exceeded. Max ${MAX_REQUESTS} requests per minute.`,
      retryAfter,
    });
  }

  next();
}

// Clean up old entries periodically
setInterval(() => {
  const now = Date.now();
  let cleaned = 0;
  for (const [ip, record] of requestCounts) {
    if (now - record.windowStart > WINDOW_MS * 2) {
      requestCounts.delete(ip);
      cleaned++;
    }
  }
  if (cleaned > 0) {
    logger.debug({ cleaned }, 'Rate limiter: cleaned stale entries');
  }
}, WINDOW_MS * 2);

module.exports = ratelimit;
