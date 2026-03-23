// HuggingFace Inference API route
// Improvements: abort on client disconnect, structured logging

const logger = require('../lib/logger');

const HF_API_URL = 'https://api-inference.huggingface.co/models';

async function chat(req, res, { model, messages, system }) {
  const startTime = Date.now();
  const hfToken = process.env.HF_TOKEN;

  if (!hfToken || hfToken === 'hf_xxxx') {
    throw new Error('HuggingFace token not configured');
  }

  // Build prompt from messages (HF text-generation format)
  let prompt = '';
  if (system) {
    prompt += `<|system|>\n${system}\n`;
  }
  for (const msg of messages) {
    if (msg.role === 'user') {
      prompt += `<|user|>\n${msg.content}\n`;
    } else if (msg.role === 'assistant') {
      prompt += `<|assistant|>\n${msg.content}\n`;
    }
  }
  prompt += '<|assistant|>\n';

  // AbortController — aborts HF request if client disconnects or timeout fires
  const controller = new AbortController();
  let clientDisconnected = false;

  const onClose = () => {
    clientDisconnected = true;
    controller.abort();
    logger.info({ model, elapsed: Date.now() - startTime }, 'Client disconnected — aborting HuggingFace request');
  };

  const onTimeout = () => {
    controller.abort();
    logger.warn({ model, elapsed: Date.now() - startTime }, 'Timeout — aborting HuggingFace request');
  };

  req.on('close', onClose);
  req.on('timeout', onTimeout);

  try {
    const hfRes = await fetch(`${HF_API_URL}/${model}`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${hfToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        inputs: prompt,
        parameters: {
          max_new_tokens: 1024,
          temperature: 0.7,
          return_full_text: false,
          do_sample: true
        },
        stream: true
      }),
      signal: controller.signal,
    });

    if (!hfRes.ok) {
      const errText = await hfRes.text();
      throw new Error(`HuggingFace error ${hfRes.status}: ${errText}`);
    }

    // Stream as SSE
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const reader = hfRes.body.getReader();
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
          if (line.startsWith('data:')) {
            const data = line.slice(5).trim();
            if (data === '[DONE]') {
              res.write('data: [DONE]\n\n');
              break;
            }
            try {
              const parsed = JSON.parse(data);
              const token = parsed.token?.text || parsed.generated_text || '';
              if (token) {
                totalTokens++;
                res.write(`data: ${JSON.stringify({ content: token })}\n\n`);
              }
            } catch {}
          }
        }
      }
    } finally {
      const elapsed = Date.now() - startTime;
      logger.info({ model, totalTokens, elapsed, provider: 'huggingface', disconnected: clientDisconnected }, 'HuggingFace stream complete');
      req.removeListener('close', onClose);
      req.removeListener('timeout', onTimeout);
      if (!clientDisconnected) {
        res.write('data: [DONE]\n\n');
      }
      res.end();
    }
  } catch (err) {
    req.removeListener('close', onClose);
    req.removeListener('timeout', onTimeout);

    if (err.name === 'AbortError' && clientDisconnected) {
      return;
    }

    throw err;
  }
}

module.exports = { chat };
