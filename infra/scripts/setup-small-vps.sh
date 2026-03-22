#!/bin/bash
set -euo pipefail

echo "=== OWASP LLM Lab — Small VPS Setup ==="

# Update system
apt-get update && apt-get upgrade -y

# Install nginx
apt-get install -y nginx

# Install Node.js 20 LTS
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs

# Install PM2
npm install -g pm2

# Create app directory
mkdir -p /var/www/owasp-llm-lab
mkdir -p /var/repo

# Set up bare git repo for deployment
cd /var/repo
git init --bare owasp-llm-lab.git

# Create post-receive hook
cat > owasp-llm-lab.git/hooks/post-receive << 'HOOK'
#!/bin/bash
set -euo pipefail
echo "=== Deploying OWASP LLM Lab ==="
GIT_WORK_TREE=/var/www/owasp-llm-lab git checkout -f
cd /var/www/owasp-llm-lab
bash infra/scripts/deploy.sh
echo "=== Deploy complete ==="
HOOK
chmod +x owasp-llm-lab.git/hooks/post-receive

# Copy nginx config
cp /var/www/owasp-llm-lab/infra/nginx/site.conf /etc/nginx/sites-available/owasp-llm-lab
ln -sf /etc/nginx/sites-available/owasp-llm-lab /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo ""
echo "=== Setup complete ==="
echo "Add git remote on your local machine:"
echo "  git remote add production ssh://root@SMALL_VPS_IP/var/repo/owasp-llm-lab.git"
echo ""
echo "Then push to deploy:"
echo "  git push production main"
