require('dotenv').config();
const express = require('express');
const cors = require('cors');
const ollamaRoutes = require('./routes/ollama');
const huggingfaceRoutes = require('./routes/huggingface');
const ratelimit = require('./middleware/ratelimit');

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:3000' }));
app.use(express.json({ limit: '1mb' }));
app.use(ratelimit);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Models endpoint — lists all models with availability status
app.get('/api/models', async (req, res) => {
  const models = [];

  // Check Ollama models
  const ollamaModels = ['mistral:7b', 'llama3:8b', 'phi3:mini', 'gemma2:9b'];
  let ollamaAvailable = false;

  try {
    const ollamaUrl = process.env.OLLAMA_URL || 'http://localhost:11434';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const ollamaRes = await fetch(`${ollamaUrl}/api/tags`, { signal: controller.signal });
    clearTimeout(timeout);

    if (ollamaRes.ok) {
      const data = await ollamaRes.json();
      const availableNames = (data.models || []).map(m => m.name);
      ollamaAvailable = true;

      for (const model of ollamaModels) {
        models.push({
          id: model,
          name: model,
          provider: 'ollama',
          available: availableNames.some(n => n.startsWith(model.split(':')[0]))
        });
      }
    }
  } catch {
    // Ollama not reachable
    for (const model of ollamaModels) {
      models.push({ id: model, name: model, provider: 'ollama', available: false });
    }
  }

  // HuggingFace models (always listed, available if token exists)
  const hfToken = process.env.HF_TOKEN;
  const hfAvailable = !!(hfToken && hfToken !== 'hf_xxxx');
  const hfModels = [
    { id: 'mistralai/Mistral-7B-Instruct-v0.3', name: 'Mistral-7B-Instruct' },
    { id: 'microsoft/Phi-3-mini-4k-instruct', name: 'Phi-3-mini' }
  ];

  for (const model of hfModels) {
    models.push({
      ...model,
      provider: 'huggingface',
      available: hfAvailable
    });
  }

  res.json({ models, ollamaAvailable, hfAvailable });
});

// Chat endpoint — routes to appropriate provider
app.post('/api/chat', async (req, res) => {
  const { model, provider, messages, system } = req.body;

  if (!model || !provider || !messages) {
    return res.status(400).json({ error: 'Missing required fields: model, provider, messages' });
  }

  try {
    if (provider === 'ollama') {
      await ollamaRoutes.chat(req, res, { model, messages, system });
    } else if (provider === 'huggingface') {
      await huggingfaceRoutes.chat(req, res, { model, messages, system });
    } else {
      res.status(400).json({ error: `Unknown provider: ${provider}` });
    }
  } catch (err) {
    console.error(`Chat error (${provider}/${model}):`, err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  }
});

app.listen(PORT, () => {
  console.log(`\n  OWASP LLM Lab Proxy`);
  console.log(`  → http://localhost:${PORT}`);
  console.log(`  → Ollama: ${process.env.OLLAMA_URL || 'http://localhost:11434'}`);
  console.log(`  → HF Token: ${process.env.HF_TOKEN ? 'configured' : 'NOT SET'}`);
  console.log(`  → CORS: ${process.env.CORS_ORIGIN || 'http://localhost:3000'}\n`);
});
