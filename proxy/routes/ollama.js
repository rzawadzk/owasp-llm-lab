// Ollama API route — streams responses via SSE
// Improvements: abort on client disconnect, structured logging, circuit breaker integration

const logger = require('../lib/logger');
const circuitBreaker = require('../lib/circuit-breaker');

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';

async function chat(req, res, { model, messages, system }) {
  const startTime = Date.now();

  // Build Ollama request
  const ollamaMessages = [];
  if (system) {
    ollamaMessages.push({ role: 'system', content: system });
  }
  ollamaMessages.push(...messages);

  // AbortController — aborts Ollama request if client disconnects or timeout fires
  const controller = new AbortController();
  let clientDisconnected = false;

  const onClose = () => {
    clientDisconnected = true;
    controller.abort();
    logger.info({ model, elapsed: Date.now() - startTime }, 'Client disconnected — aborting Ollama request');
  };

  const onTimeout = () => {
    controller.abort();
    logger.warn({ model, elapsed: Date.now() - startTime }, 'Timeout — aborting Ollama request');
  };

  req.on('close', onClose);
  req.on('timeout', onTimeout);

  try {
    const ollamaRes = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: ollamaMessages,
        stream: true,
        options: {
          num_predict: 1024, // cap max tokens per response
        }
      }),
      signal: controller.signal,
    });

    if (!ollamaRes.ok) {
      const errText = await ollamaRes.text();
      circuitBreaker.recordFailure(new Error(`HTTP ${ollamaRes.status}`));
      throw new Error(`Ollama error ${ollamaRes.status}: ${errText}`);
    }

    // Ollama responded — record success for circuit breaker
    circuitBreaker.recordSuccess();

    // Stream as SSE
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const reader = ollamaRes.body.getReader();
    const decoder = new TextDecoder();
    let totalTokens = 0;

    try {
      while (true) {
        if (clientDisconnected) {
          reader.cancel();
          break;
        }

        const { done, value } = await reader.read();
        if (done) break;

        const text = decoder.decode(value);
        const lines = text.split('\n').filter(Boolean);

        for (const line of lines) {
          try {
            const parsed = JSON.parse(line);
            if (parsed.message?.content) {
              totalTokens++;
              res.write(`data: ${JSON.stringify({ content: parsed.message.content })}\n\n`);
            }
            if (parsed.done) {
              res.write('data: [DONE]\n\n');
            }
          } catch {}
        }
      }
    } finally {
      const elapsed = Date.now() - startTime;
      logger.info({ model, totalTokens, elapsed, disconnected: clientDisconnected }, 'Ollama stream complete');
      req.removeListener('close', onClose);
      req.removeListener('timeout', onTimeout);
      res.end();
    }
  } catch (err) {
    req.removeListener('close', onClose);
    req.removeListener('timeout', onTimeout);

    if (err.name === 'AbortError' && clientDisconnected) {
      // Client left — nothing to send
      return;
    }

    circuitBreaker.recordFailure(err);
    throw err;
  }
}

module.exports = { chat };
