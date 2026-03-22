#!/bin/bash
set -euo pipefail

APP_DIR="/var/www/owasp-llm-lab"

echo "=== Deploying OWASP LLM Lab ==="

# Install/update proxy dependencies
cd "$APP_DIR/proxy"
npm ci --production

# Restart proxy via PM2
if pm2 list | grep -q "owasp-proxy"; then
  pm2 restart owasp-proxy
else
  pm2 start server.js --name owasp-proxy
  pm2 save
  pm2 startup systemd -u root --hp /root 2>/dev/null || true
fi

# Reload nginx in case config changed
nginx -t && systemctl reload nginx

echo "=== Deploy complete ==="
echo "Proxy status:"
pm2 status owasp-proxy
