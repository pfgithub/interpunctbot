#!/usr/bin/env bash
# Run as root on a Debian/Ubuntu machine (e.g. a provider's rescue system) to let a Claude Code
# cloud session SSH in over HTTPS: Caddy (Let's Encrypt) on 443 passes WebSocket connections
# under /ssh-tunnel/ (TUNNEL_PATH) to websockify, which forwards only to this machine's own
# sshd. Logins still need the session's SSH key, which this adds to root's authorized_keys.
#
#   bash rescue-access.sh DOMAIN   (DOMAIN must already point at this machine; ports 80/443 open)
#
# Nothing here survives a reboot of the rescue system. Undo by hand: pkill websockify;
# systemctl stop caddy (or pkill caddy); remove the claude-cloud-session line from
# /root/.ssh/authorized_keys.
#
# It runs alone on the rescue system, so it can't read nix/agent-access.json: its three values
# are copied here (tests/unit/nix/agent-access.test.ts checks they match).
set -euo pipefail
DOMAIN=${1:?usage: bash rescue-access.sh DOMAIN}
PORT=8091
TUNNEL_PATH=ssh-tunnel
AGENT_KEY='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFFLz7tHkkHJZbIk4YTgsSLqYcpNVk7afP/o1n8VqMzi claude-cloud-session-interpunct-test'

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q caddy websockify

mkdir -p /root/.ssh && chmod 700 /root/.ssh
touch /root/.ssh/authorized_keys && chmod 600 /root/.ssh/authorized_keys
grep -qF "$AGENT_KEY" /root/.ssh/authorized_keys || echo "$AGENT_KEY" >> /root/.ssh/authorized_keys

cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
	handle /$TUNNEL_PATH/* {
		reverse_proxy 127.0.0.1:$PORT
	}
	respond 404
}
EOF

pkill -f "websockify 127.0.0.1:$PORT" || true
nohup websockify "127.0.0.1:$PORT" 127.0.0.1:22 > /var/log/agent-websockify.log 2>&1 &
systemctl restart caddy 2>/dev/null || { pkill caddy || true; nohup caddy run --config /etc/caddy/Caddyfile > /var/log/agent-caddy.log 2>&1 & }

for _ in $(seq 1 30); do
	code=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/" || true)
	[[ $code == 404 ]] && break
	sleep 2
done
[[ ${code:-} == 404 ]] || echo "WARNING: https://$DOMAIN/ not answering yet (got '${code:-none}'); see journalctl -u caddy" >&2
echo
echo "Send this to the Claude session:"
echo "  domain:   $DOMAIN"
echo "  host key: $(cat /etc/ssh/ssh_host_ed25519_key.pub)"
