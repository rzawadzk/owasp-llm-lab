// Basic rate limiting — ironic given LLM10 (Unbounded Consumption)
const requestCounts = new Map();

const WINDOW_MS = 60 * 1000; // 1 minute
const MAX_REQUESTS = 30; // per window

function ratelimit(req, res, next) {
  // Only rate-limit chat endpoint
  if (req.path !== '/api/chat') return next();

  const ip = req.ip || req.connection.remoteAddress || 'unknown';
  const now = Date.now();
  const record = requestCounts.get(ip);

  if (!record || now - record.windowStart > WINDOW_MS) {
    requestCounts.set(ip, { windowStart: now, count: 1 });
    return next();
  }

  record.count++;

  if (record.count > MAX_REQUESTS) {
    return res.status(429).json({
      error: `Rate limit exceeded. Max ${MAX_REQUESTS} requests per minute.`,
      retryAfter: Math.ceil((record.windowStart + WINDOW_MS - now) / 1000)
    });
  }

  next();
}

// Clean up old entries periodically
setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of requestCounts) {
    if (now - record.windowStart > WINDOW_MS * 2) {
      requestCounts.delete(ip);
    }
  }
}, WINDOW_MS * 2);

module.exports = ratelimit;
