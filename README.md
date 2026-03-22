# OWASP LLM Top 10 — Interactive Attack Lab

Interactive learning site for the OWASP LLM Top 10 with a live attack-testing chatbot.

## Architecture

```
Small VPS — static site + API proxy
├── nginx (serves frontend, reverse-proxies /api/* to proxy)
├── frontend/ (vanilla HTML + JS, no framework, no build step)
└── proxy/ (Node.js Express — holds API keys server-side)
    ├── routes to Ollama on Medium VPS (primary)
    └── routes to HuggingFace Inference API (fallback)

Medium VPS — Ollama server
└── Ollama with models: mistral:7b, llama3:8b, phi3:mini, gemma2:9b
```

## Local Development

```bash
# 1. Install proxy dependencies
cd proxy && npm install

# 2. Copy env and fill in your values
cp proxy/.env.example proxy/.env

# 3. Start everything
./dev/start-dev.sh
```

Frontend: http://localhost:3000
Proxy API: http://localhost:3001

## Deployment

See `infra/scripts/` for VPS setup and deployment scripts.
