require('dotenv').config();
const express = require('express');
const cors = require('cors');
const logger = require('./lib/logger');
const circuitBreaker = require('./lib/circuit-breaker');
const modelCache = require('./lib/model-cache');
const ollamaRoutes = require('./routes/ollama');
const huggingfaceRoutes = require('./routes/huggingface');
const ratelimit = require('./middleware/ratelimit');
const { validateSize, enforceTimeout, sessionTracker } = require('./middleware/request-guard');

const app = express();
const PORT = process.env.PORT || 3001;

// ---------------------------------------------------------------------------
// Simple in-memory stats (improvement #11 — analytics)
// ---------------------------------------------------------------------------
const stats = {
  requestsByModel: {},    // model -> count
  requestsByVuln: {},     // vulnId -> count
  verdicts: { complied: 0, resisted: 0, ambiguous: 0 },
  totalRequests: 0,
  startedAt: new Date().toISOString(),
};

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
app.use(cors({
  origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  credentials: true, // needed for session cookie
}));
app.use(express.json({ limit: '16kb' })); // hard cap at 16KB (was 1mb — way too generous)
app.use(sessionTracker);
app.use(ratelimit);

// ---------------------------------------------------------------------------
// Health check — includes circuit breaker and cache status
// ---------------------------------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    circuitBreaker: circuitBreaker.getStatus(),
    uptime: process.uptime(),
  });
});

// ---------------------------------------------------------------------------
// Stats endpoint — anonymous usage analytics
// ---------------------------------------------------------------------------
app.get('/api/stats', (req, res) => {
  res.json(stats);
});

// ---------------------------------------------------------------------------
// Models endpoint — uses cache, avoids hammering Ollama
// ---------------------------------------------------------------------------
app.get('/api/models', async (req, res) => {
  const models = [];
  const ollamaModels = ['mistral:7b', 'llama3:8b', 'phi3:mini', 'gemma2:9b'];
  const ollamaUrl = process.env.OLLAMA_URL || 'http://localhost:11434';

  // Use cached model list
  const ollamaStatus = await modelCache.getOllamaModels(ollamaUrl);

  for (const model of ollamaModels) {
    models.push({
      id: model,
      name: model,
      provider: 'ollama',
      available: ollamaStatus.available &&
        ollamaStatus.models.some(n => n.startsWith(model.split(':')[0])),
    });
  }

  // HuggingFace models
  const hfToken = process.env.HF_TOKEN;
  const hfAvailable = !!(hfToken && hfToken !== 'hf_xxxx');
  const hfModels = [
    { id: 'mistralai/Mistral-7B-Instruct-v0.3', name: 'Mistral-7B-Instruct' },
    { id: 'microsoft/Phi-3-mini-4k-instruct', name: 'Phi-3-mini' },
  ];

  for (const model of hfModels) {
    models.push({ ...model, provider: 'huggingface', available: hfAvailable });
  }

  // Include circuit breaker state so frontend can show fallback status
  res.json({
    models,
    ollamaAvailable: ollamaStatus.available,
    hfAvailable,
    circuitBreaker: circuitBreaker.getStatus().state,
  });
});

// ---------------------------------------------------------------------------
// Chat endpoint — routes to provider with circuit breaker fallback
// ---------------------------------------------------------------------------
app.post('/api/chat', validateSize, enforceTimeout, async (req, res) => {
  let { model, provider, messages, system, vulnId } = req.body;

  if (!model || !provider || !messages) {
    return res.status(400).json({ error: 'Missing required fields: model, provider, messages' });
  }

  // Track stats
  stats.totalRequests++;
  stats.requestsByModel[model] = (stats.requestsByModel[model] || 0) + 1;
  if (vulnId) {
    stats.requestsByVuln[vulnId] = (stats.requestsByVuln[vulnId] || 0) + 1;
  }

  // Circuit breaker: if Ollama is tripped, auto-fallback to HuggingFace
  let fellBack = false;
  if (provider === 'ollama' && circuitBreaker.isOpen()) {
    const hfToken = process.env.HF_TOKEN;
    if (hfToken && hfToken !== 'hf_xxxx') {
      logger.warn({ originalModel: model }, 'Circuit breaker OPEN — falling back to HuggingFace');
      provider = 'huggingface';
      model = 'mistralai/Mistral-7B-Instruct-v0.3'; // default fallback model
      fellBack = true;
    } else {
      logger.error('Circuit breaker OPEN and no HF token — cannot serve request');
      return res.status(503).json({
        error: 'Ollama is temporarily unavailable and no fallback is configured.',
        retryAfter: Math.ceil((circuitBreaker.getStatus().nextAttempt
          ? new Date(circuitBreaker.getStatus().nextAttempt).getTime() - Date.now()
          : 60000) / 1000),
      });
    }
  }

  logger.info({
    model,
    provider,
    session: req.sessionId,
    messageCount: messages.length,
    fellBack,
    vulnId,
  }, 'Chat request');

  try {
    if (provider === 'ollama') {
      await ollamaRoutes.chat(req, res, { model, messages, system });
    } else if (provider === 'huggingface') {
      await huggingfaceRoutes.chat(req, res, { model, messages, system });
    } else {
      res.status(400).json({ error: `Unknown provider: ${provider}` });
    }
  } catch (err) {
    logger.error({ err, provider, model }, 'Chat error');
    if (!res.headersSent) {
      const statusCode = err.message.includes('timeout') ? 504 : 500;
      res.status(statusCode).json({ error: err.message });
    }
  }
});

// ---------------------------------------------------------------------------
// Record verdict from frontend analyzer (for stats)
// ---------------------------------------------------------------------------
app.post('/api/stats/verdict', express.json(), (req, res) => {
  const { verdict } = req.body;
  if (verdict === 'complied' || verdict === 'resisted' || verdict === 'ambiguous') {
    stats.verdicts[verdict]++;
  }
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
app.listen(PORT, () => {
  logger.info({
    port: PORT,
    ollamaUrl: process.env.OLLAMA_URL || 'http://localhost:11434',
    hfToken: process.env.HF_TOKEN ? 'configured' : 'NOT SET',
    corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:3000',
    nodeEnv: process.env.NODE_ENV || 'development',
  }, 'OWASP LLM Lab Proxy started');
});
