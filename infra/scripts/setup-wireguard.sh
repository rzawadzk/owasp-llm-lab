#!/bin/bash
# =============================================================================
# WireGuard tunnel setup between Small VPS and Medium VPS
# Encrypts all Ollama traffic — the Ollama port never touches the public internet
#
# Run this script on BOTH servers with the appropriate role:
#   On Small VPS:  ./setup-wireguard.sh small MEDIUM_VPS_PUBLIC_IP
#   On Medium VPS: ./setup-wireguard.sh medium SMALL_VPS_PUBLIC_IP
#
# After setup:
#   Small VPS → Medium VPS Ollama at 10.0.0.2:11434 (over encrypted tunnel)
#   Update .env: OLLAMA_URL=http://10.0.0.2:11434
# =============================================================================

set -euo pipefail

ROLE="${1:-}"
PEER_PUBLIC_IP="${2:-}"

if [[ -z "$ROLE" || -z "$PEER_PUBLIC_IP" ]]; then
  echo "Usage: $0 <small|medium> <peer_public_ip>"
  echo ""
  echo "  On Small VPS:  $0 small <MEDIUM_VPS_PUBLIC_IP>"
  echo "  On Medium VPS: $0 medium <SMALL_VPS_PUBLIC_IP>"
  exit 1
fi

echo "=== Installing WireGuard ==="
apt-get update -qq
apt-get install -y wireguard

echo "=== Generating keys ==="
umask 077
wg genkey | tee /etc/wireguard/private.key | wg pubkey > /etc/wireguard/public.key

PRIVATE_KEY=$(cat /etc/wireguard/private.key)
PUBLIC_KEY=$(cat /etc/wireguard/public.key)

if [[ "$ROLE" == "small" ]]; then
  # Small VPS = 10.0.0.1 (client — connects to Ollama)
  LOCAL_IP="10.0.0.1/24"
  PEER_ALLOWED="10.0.0.2/32"

  cat > /etc/wireguard/wg0.conf << EOF
[Interface]
PrivateKey = ${PRIVATE_KEY}
Address = ${LOCAL_IP}
ListenPort = 51820

[Peer]
# Medium VPS public key (paste after running setup on Medium VPS)
PublicKey = MEDIUM_VPS_PUBLIC_KEY_HERE
Endpoint = ${PEER_PUBLIC_IP}:51820
AllowedIPs = ${PEER_ALLOWED}
PersistentKeepalive = 25
EOF

  echo ""
  echo "=== Small VPS setup complete ==="
  echo "WireGuard IP: 10.0.0.1"
  echo ""
  echo "YOUR PUBLIC KEY (give this to Medium VPS):"
  echo "  ${PUBLIC_KEY}"
  echo ""
  echo "NEXT STEPS:"
  echo "  1. Run this script on Medium VPS"
  echo "  2. Paste Medium VPS's public key into /etc/wireguard/wg0.conf"
  echo "  3. Run: systemctl enable --now wg-quick@wg0"
  echo "  4. Update proxy .env: OLLAMA_URL=http://10.0.0.2:11434"
  echo "  5. Test: ping 10.0.0.2"

elif [[ "$ROLE" == "medium" ]]; then
  # Medium VPS = 10.0.0.2 (server — runs Ollama)
  LOCAL_IP="10.0.0.2/24"
  PEER_ALLOWED="10.0.0.1/32"

  cat > /etc/wireguard/wg0.conf << EOF
[Interface]
PrivateKey = ${PRIVATE_KEY}
Address = ${LOCAL_IP}
ListenPort = 51820

[Peer]
# Small VPS public key (paste after running setup on Small VPS)
PublicKey = SMALL_VPS_PUBLIC_KEY_HERE
Endpoint = ${PEER_PUBLIC_IP}:51820
AllowedIPs = ${PEER_ALLOWED}
PersistentKeepalive = 25
EOF

  echo ""
  echo "=== Medium VPS setup complete ==="
  echo "WireGuard IP: 10.0.0.2"
  echo ""
  echo "YOUR PUBLIC KEY (give this to Small VPS):"
  echo "  ${PUBLIC_KEY}"
  echo ""
  echo "NEXT STEPS:"
  echo "  1. Paste Small VPS's public key into /etc/wireguard/wg0.conf"
  echo "  2. Run: systemctl enable --now wg-quick@wg0"
  echo "  3. Allow WireGuard port: ufw allow 51820/udp"
  echo "  4. Bind Ollama to WireGuard IP only:"
  echo "     Edit /etc/systemd/system/ollama.service.d/override.conf:"
  echo "       Environment=\"OLLAMA_HOST=10.0.0.2:11434\""
  echo "  5. Remove the old UFW rule that exposed 11434 publicly"
  echo "  6. Test: ping 10.0.0.1"

else
  echo "Error: role must be 'small' or 'medium'"
  exit 1
fi

echo ""
echo "=== Firewall: allow WireGuard port ==="
ufw allow 51820/udp
echo "Done."
