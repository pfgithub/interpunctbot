#!/usr/bin/env bash
# For a Claude Code cloud session: reach a VM that runs nix/agent-access.nix over SSH, through
# the session's HTTPS proxy (SSH inside a WebSocket inside HTTPS). Writes an ~/.ssh/config
# entry for DOMAIN, so plain `ssh` and `nixos-rebuild --target-host` work afterwards:
#
#   AGENT_HOSTKEY="ssh-ed25519 AAAA..." scripts/agent/ssh.sh DOMAIN
#   ssh DOMAIN uptime
#   nixos-rebuild switch --flake .#interpunct-test --target-host root@DOMAIN
#
# The key is ~/.ssh/interpunct_vm (created by the session; its public half goes in
# nix/hosts/interpunct-test/configuration.nix). AGENT_HOSTKEY is the VM's host key line, from
# /etc/ssh/ssh_host_ed25519_key.pub, given by the owner: it pins the server. Without it the
# first connection trusts whatever answers. (The proxy re-terminates TLS, so the HTTPS
# certificate the client sees isn't the VM's; the SSH host key is what authenticates it.)
set -euo pipefail
DOMAIN=${1:?usage: scripts/agent/ssh.sh DOMAIN}
nixb() { nix --extra-experimental-features 'nix-command flakes' build --no-link --print-out-paths "$@" | tail -1; }
command -v ssh >/dev/null || echo "ssh not on PATH; use $(nixb nixpkgs#openssh)/bin/ssh" >&2
WSTUNNEL=$(command -v wstunnel || echo "$(nixb nixpkgs#wstunnel)/bin/wstunnel")
PREFIX=${AGENT_PATH_PREFIX:-ssh-tunnel}
PROXY=${HTTPS_PROXY:-${https_proxy:-}}
PROXY=${PROXY#http://}; PROXY=${PROXY%/}

mkdir -p ~/.ssh && chmod 700 ~/.ssh
[[ -f ~/.ssh/interpunct_vm ]] || ssh-keygen -q -t ed25519 -N '' -C claude-cloud-session-interpunct-test -f ~/.ssh/interpunct_vm
KNOWN=~/.ssh/known_hosts_agent
if [[ -n ${AGENT_HOSTKEY:-} ]]; then echo "$DOMAIN $AGENT_HOSTKEY" > "$KNOWN"; CHECK=yes; else CHECK=accept-new; fi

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
  ProxyCommand $WSTUNNEL client ${PROXY:+--http-proxy $PROXY} -P $PREFIX -L stdio://127.0.0.1:22 wss://$DOMAIN:443
# agent-access $DOMAIN end
CONF
echo "ok: ssh $DOMAIN"
