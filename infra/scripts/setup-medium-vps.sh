#!/bin/bash
set -euo pipefail

echo "=== OWASP LLM Lab — Medium VPS (Ollama) Setup ==="

# Update system
apt-get update && apt-get upgrade -y

# Install Ollama
curl -fsSL https://ollama.com/install.sh | sh

# Configure Ollama to listen on all interfaces (for Small VPS access)
mkdir -p /etc/systemd/system/ollama.service.d
cat > /etc/systemd/system/ollama.service.d/override.conf << 'EOF'
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
EOF

systemctl daemon-reload
systemctl enable ollama
systemctl restart ollama

# Wait for Ollama to start
echo "Waiting for Ollama to start..."
sleep 5

# Pull models
echo "Pulling models (this will take a while)..."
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
echo "  ufw enable"
