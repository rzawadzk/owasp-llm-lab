#!/bin/bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

echo ""
echo "  ╔══════════════════════════════════════╗"
echo "  ║  OWASP LLM Top 10 — Attack Lab      ║"
echo "  ║  Development Server                  ║"
echo "  ╚══════════════════════════════════════╝"
echo ""

# Check Ollama
echo -n "  Ollama: "
if curl -s http://localhost:11434/api/tags > /dev/null 2>&1; then
  MODELS=$(curl -s http://localhost:11434/api/tags | python3 -c "import sys,json; d=json.load(sys.stdin); print(', '.join(m['name'] for m in d.get('models',[])))" 2>/dev/null || echo "available")
  echo "✓ running ($MODELS)"
else
  echo "✗ not running (will use HuggingFace fallback)"
fi

# Check HF token
echo -n "  HF Token: "
if [ -f "$ROOT_DIR/proxy/.env" ]; then
  if grep -q "HF_TOKEN=hf_" "$ROOT_DIR/proxy/.env" && ! grep -q "HF_TOKEN=hf_xxxx" "$ROOT_DIR/proxy/.env"; then
    echo "✓ configured"
  else
    echo "✗ not set (edit proxy/.env)"
  fi
else
  echo "✗ no .env file (copy proxy/.env.example to proxy/.env)"
fi

echo ""

# Install dependencies if needed
if [ ! -d "$ROOT_DIR/proxy/node_modules" ]; then
  echo "  Installing proxy dependencies..."
  cd "$ROOT_DIR/proxy" && npm install
  echo ""
fi

# Start proxy with nodemon (background)
echo "  Starting proxy on http://localhost:3001 ..."
cd "$ROOT_DIR/proxy"
npx nodemon server.js &
PROXY_PID=$!

# Start frontend static server (background)
echo "  Starting frontend on http://localhost:3000 ..."
cd "$ROOT_DIR"
npx serve frontend -l 3000 -s &
FRONTEND_PID=$!

echo ""
echo "  ┌─────────────────────────────────────┐"
echo "  │  Frontend: http://localhost:3000     │"
echo "  │  Proxy:    http://localhost:3001     │"
echo "  │                                     │"
echo "  │  Press Ctrl+C to stop both servers  │"
echo "  └─────────────────────────────────────┘"
echo ""

# Cleanup on exit
cleanup() {
  echo ""
  echo "  Shutting down..."
  kill $PROXY_PID 2>/dev/null || true
  kill $FRONTEND_PID 2>/dev/null || true
  exit 0
}
trap cleanup SIGINT SIGTERM

# Wait for both
wait
