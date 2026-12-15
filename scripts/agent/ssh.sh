#!/usr/bin/env bash
# For a Claude Code cloud session: reach a machine that runs nix/agent-access.nix (NixOS) or
# scripts/agent/rescue-access.sh (Debian/Ubuntu, e.g. a rescue system) over SSH, through the
# session's HTTPS proxy (SSH inside a WebSocket inside HTTPS). Writes an ~/.ssh/config entry for
# DOMAIN, so plain `ssh` and `nixos-rebuild --target-host` work afterwards:
#
#   AGENT_HOSTKEY="ssh-ed25519 AAAA..." scripts/agent/ssh.sh DOMAIN
#   ssh DOMAIN uptime
#
# The key is ~/.ssh/interpunct_vm (created here if missing; its public half goes in
# nix/agent-access.json's sessionKey). AGENT_HOSTKEY is the
# machine's host key line from /etc/ssh/ssh_host_ed25519_key.pub, given by the owner: it pins
# the server. (The proxy re-terminates TLS, so the HTTPS certificate isn't what authenticates it.)
set -euo pipefail
DOMAIN=${1:?usage: scripts/agent/ssh.sh DOMAIN}
REPO=$(cd "$(dirname "$0")/../.." && pwd)
NODE=$(command -v node)
# interpunct.agentAccess.pathPrefix's default
TUNNEL_PATH=$("$NODE" -p "require('$REPO/nix/agent-access.json').pathPrefix")
[[ -d $REPO/node_modules/ws ]] || (cd "$REPO" && npm ci --silent)

mkdir -p ~/.ssh && chmod 700 ~/.ssh
[[ -f ~/.ssh/interpunct_vm ]] || ssh-keygen -q -t ed25519 -N '' -C claude-cloud-session-interpunct-test -f ~/.ssh/interpunct_vm
KNOWN=~/.ssh/known_hosts_agent
if [[ -n ${AGENT_HOSTKEY:-} ]]; then
  grep -v "^$DOMAIN " "$KNOWN" 2>/dev/null > "$KNOWN.new" || true
  echo "$DOMAIN $AGENT_HOSTKEY" >> "$KNOWN.new"; mv "$KNOWN.new" "$KNOWN"; CHECK=yes
else CHECK=accept-new; fi

touch ~/.ssh/config
sed -i "/^# agent-access $DOMAIN begin/,/^# agent-access $DOMAIN end/d" ~/.ssh/config
cat >> ~/.ssh/config <<CONF
# agent-access $DOMAIN begin
Host $DOMAIN
  User root
  IdentityFile ~/.ssh/interpunct_vm
  IdentitiesOnly yes
  UserKnownHostsFile $KNOWN
  StrictHostKeyChecking $CHECK
  ServerAliveInterval 30
  ProxyCommand $NODE $REPO/scripts/agent/ws-proxycommand.mjs wss://$DOMAIN/$TUNNEL_PATH/
# agent-access $DOMAIN end
CONF
echo "ok: ssh $DOMAIN"
