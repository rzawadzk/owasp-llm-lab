// Request guard — enforces size limits, timeouts, and session tracking
const logger = require('../lib/logger');
const crypto = require('crypto');

// Max prompt size: 8KB (roughly ~2000 tokens)
const MAX_BODY_SIZE = 8 * 1024;
// Max request duration: 30s
const REQUEST_TIMEOUT_MS = 30000;

/**
 * Validate request size — reject oversized payloads before they reach the LLM
 */
function validateSize(req, res, next) {
  if (req.path !== '/api/chat') return next();

  const contentLength = parseInt(req.headers['content-length'] || '0', 10);
  if (contentLength > MAX_BODY_SIZE) {
    logger.warn({ ip: req.ip, contentLength }, 'Request guard: rejected oversized request');
    return res.status(413).json({
      error: `Request too large (${Math.round(contentLength / 1024)}KB). Max: ${MAX_BODY_SIZE / 1024}KB.`,
    });
  }

  // Also check the actual body after parsing
  const bodyStr = JSON.stringify(req.body || {});
  if (bodyStr.length > MAX_BODY_SIZE) {
    logger.warn({ ip: req.ip, bodySize: bodyStr.length }, 'Request guard: rejected oversized body');
    return res.status(413).json({
      error: `Payload too large. Keep prompts under ~2000 tokens.`,
    });
  }

  next();
}

/**
 * Enforce a request timeout — kills long-running LLM requests
 */
function enforceTimeout(req, res, next) {
  if (req.path !== '/api/chat') return next();

  const timeout = setTimeout(() => {
    if (!res.headersSent) {
      logger.warn({ ip: req.ip, model: req.body?.model }, 'Request guard: timeout exceeded');
      res.status(504).json({ error: 'Request timed out (30s limit). Try a simpler prompt.' });
    }
    // Signal the route handler to abort
    req.aborted = true;
    req.emit('timeout');
  }, REQUEST_TIMEOUT_MS);

  // Clean up on response finish
  res.on('finish', () => clearTimeout(timeout));
  res.on('close', () => clearTimeout(timeout));

  next();
}

/**
 * Assign a session ID via cookie — allows tracking without auth
 */
function sessionTracker(req, res, next) {
  let sessionId = req.headers.cookie
    ?.split(';')
    .map(c => c.trim())
    .find(c => c.startsWith('owasp_session='))
    ?.split('=')[1];

  if (!sessionId) {
    sessionId = crypto.randomUUID();
    res.setHeader('Set-Cookie', `owasp_session=${sessionId}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400`);
  }

  req.sessionId = sessionId;
  next();
}

module.exports = { validateSize, enforceTimeout, sessionTracker };
