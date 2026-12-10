#!/usr/bin/env bash
# From a Claude Code cloud session: deploy the working tree to the test VM through the tunnel.
# Copies the tracked files over and starts scripts/agent/vm-deploy.sh there in a detached unit
# (so a dropped tunnel can't kill it): nixos-rebuild switch, then a local tunnel self-test, with
# a temporary websockify as the fallback. Prints progress as it happens and stops at the first
# failure.
#
#   scripts/agent/deploy-test-vm.sh [DOMAIN]      (default bot.interpunct.pfg.pw; run ssh.sh first)
set -euo pipefail
DOMAIN=${1:-bot.interpunct.pfg.pw}
cd "$(dirname "$0")/../.."

git ls-files -cz | tar --null -T - -cz | ssh "$DOMAIN" 'rm -rf /root/src && mkdir /root/src && tar -xzf - -C /root/src'
ssh -n "$DOMAIN" 'install -m 755 /root/src/scripts/agent/vm-deploy.sh /root/vm-deploy.sh
  install -m 644 /root/src/scripts/agent/tunnel-selftest.py /root/tunnel-selftest.py
  : > /root/deploy.log
  systemd-run --unit "agent-deploy-$(date +%s)" -p StandardOutput=append:/root/deploy.log \
    -p StandardError=append:/root/deploy.log /root/vm-deploy.sh'

seen=0
for _ in $(seq 1 180); do
  sleep 5
  if ! out=$(ssh -n "$DOMAIN" 'cat /root/deploy.log' 2>/dev/null); then
    echo "(tunnel not answering, retrying)"; continue
  fi
  echo "$out" | tail -n +$((seen + 1)); seen=$(echo "$out" | wc -l)
  grep -q DONE-OK <<<"$out" && exit 0
  grep -q DONE-FAILED <<<"$out" && exit 1
done
echo "no result after 15 minutes"; exit 1
