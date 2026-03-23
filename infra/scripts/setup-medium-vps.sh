#!/bin/bash
set -euo pipefail

echo "=== OWASP LLM Lab — Medium VPS (Ollama) Setup ==="

# Update system
apt-get update && apt-get upgrade -y

# Install Ollama
curl -fsSL https://ollama.com/install.sh | sh

# Configure Ollama: listen on all interfaces, extend model keep-alive
mkdir -p /etc/systemd/system/ollama.service.d
cat > /etc/systemd/system/ollama.service.d/override.conf << 'EOF'
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
# Keep models loaded in GPU memory for 10 minutes (default is 5m)
# Prevents cold-load delays when users browse between attacks
Environment="OLLAMA_KEEP_ALIVE=10m"
# Limit concurrent model loads to prevent OOM on medium VPS
Environment="OLLAMA_MAX_LOADED_MODELS=2"
# Cap parallel requests to prevent resource exhaustion
Environment="OLLAMA_NUM_PARALLEL=2"
EOF

systemctl daemon-reload
systemctl enable ollama
systemctl restart ollama

# Wait for Ollama to start
echo "Waiting for Ollama to start..."
sleep 5

# Pull models
echo "Pulling models (this will take a while — ~30GB total)..."
ollama pull mistral:7b
ollama pull llama3:8b
ollama pull phi3:mini
ollama pull gemma2:9b

echo ""
echo "=== Setup complete ==="
echo "Models installed:"
ollama list
echo ""
echo "IMPORTANT: Configure firewall to only allow connections from Small VPS:"
echo "  ufw allow from SMALL_VPS_IP to any port 11434"
echo "  ufw deny 11434"
echo "  ufw allow 22"
echo "  ufw allow 51820/udp   # if using WireGuard tunnel (recommended)"
echo "  ufw enable"
echo ""
echo "RECOMMENDED: Set up WireGuard tunnel instead of exposing port 11434:"
echo "  See infra/scripts/setup-wireguard.sh"
