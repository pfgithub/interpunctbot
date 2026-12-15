#!/usr/bin/env bash
# From a Claude Code cloud session: deploy the working tree (uncommitted changes included) to a
# machine running nix/agent-access.nix, through the tunnel.
# Copies the tracked files over and starts scripts/agent/vm-deploy.sh there in a detached unit
# (so a dropped tunnel can't kill it): nixos-rebuild switch, then a local tunnel self-test, with
# a temporary websockify as the fallback. Prints progress as it happens and stops at the first
# failure.
#
#   scripts/agent/deploy-test-vm.sh DOMAIN [CONFIG]
# DOMAIN is the test machine (run ssh.sh first); it is required, and the production host is
# refused: production is deployed by the Deploy workflow only. CONFIG is the flake's
# nixosConfigurations name (default interpunct).
set -euo pipefail
# the production host's domain (nix/hosts/interpunct/configuration.nix)
PRODUCTION=bot.interpunct.pfg.pw
[[ $# -ge 1 ]] || { echo "usage: deploy-test-vm.sh DOMAIN [CONFIG] (a test machine, not production)"; exit 1; }
DOMAIN=$1
CONFIG=${2:-interpunct}
[[ ${DOMAIN,,} != "$PRODUCTION" ]] || {
  echo "refusing to deploy to production ($PRODUCTION): use the Deploy workflow"; exit 1
}
[[ $CONFIG =~ ^[a-z0-9-]+$ ]] || { echo "bad CONFIG: $CONFIG"; exit 1; }
cd "$(dirname "$0")/../.."

# The working tree as it is: tracked and new (not ignored) files, minus deleted ones.
git ls-files -coz --exclude-standard | while IFS= read -rd '' f; do [[ -e $f ]] && printf '%s\0' "$f"; done \
  | tar --null -T - -cz | ssh "$DOMAIN" 'rm -rf /root/src && mkdir /root/src && tar -xzf - -C /root/src'
ssh -n "$DOMAIN" "CONFIG=$CONFIG; "'install -m 755 /root/src/scripts/agent/vm-deploy.sh /root/vm-deploy.sh
  install -m 644 /root/src/scripts/agent/tunnel-selftest.py /root/tunnel-selftest.py
  : > /root/deploy.log
  systemd-run --unit "agent-deploy-$(date +%s)" -p StandardOutput=append:/root/deploy.log \
    -p StandardError=append:/root/deploy.log /root/vm-deploy.sh $CONFIG'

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
