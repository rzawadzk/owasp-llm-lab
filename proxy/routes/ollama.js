// Ollama API route — streams responses via SSE

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';

async function chat(req, res, { model, messages, system }) {
  // Build Ollama request
  const ollamaMessages = [];
  if (system) {
    ollamaMessages.push({ role: 'system', content: system });
  }
  ollamaMessages.push(...messages);

  const ollamaRes = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: ollamaMessages,
      stream: true
    })
  });

  if (!ollamaRes.ok) {
    const errText = await ollamaRes.text();
    throw new Error(`Ollama error ${ollamaRes.status}: ${errText}`);
  }

  // Stream as SSE
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const reader = ollamaRes.body.getReader();
  const decoder = new TextDecoder();

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const text = decoder.decode(value);
      const lines = text.split('\n').filter(Boolean);

      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);
          if (parsed.message?.content) {
            res.write(`data: ${JSON.stringify({ content: parsed.message.content })}\n\n`);
          }
          if (parsed.done) {
            res.write('data: [DONE]\n\n');
          }
        } catch {}
      }
    }
  } finally {
    res.end();
  }
}

module.exports = { chat };
