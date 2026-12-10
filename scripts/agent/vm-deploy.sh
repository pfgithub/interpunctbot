#!/run/current-system/sw/bin/bash
# Runs ON the test VM (started by scripts/agent/deploy-test-vm.sh in a detached systemd unit):
# nixos-rebuild switch from /root/src, then a local tunnel self-test. If the new websockify
# fails it, a temporary websockify is started so the cloud session keeps access.
# Writes progress lines ending in DONE-OK or DONE-FAILED.
#   vm-deploy.sh [CONFIG]     (the flake's nixosConfigurations name; default interpunct-test)
set -uo pipefail
CONFIG=${1:-interpunct-test}
export PATH=/run/current-system/sw/bin
log() { echo "[$(date +%T)] $*"; }

ws_bin() { systemctl show -P ExecStart interpunct-agent-websockify | grep -o '/nix/store/[^ ;]*/bin/websockify' | head -1; }
selftest() {
  local ws py
  ws=$(ws_bin)
  py=$(head -1 "$(dirname "$ws")/.websockify-wrapped" | sed 's/^#!//; s/ .*//')
  "$py" /root/tunnel-selftest.py >/dev/null 2>&1
}

log "rebuild start (.#$CONFIG)"
if ! nixos-rebuild switch --flake "path:/root/src#$CONFIG" > /root/rebuild.log 2>&1; then
  tail -15 /root/rebuild.log
  log "rebuild FAILED (nothing switched)"; log DONE-FAILED; exit 1
fi
log "rebuild ok: $(readlink /run/current-system)"

systemctl stop 'agent-ws-*' 2>/dev/null || true
systemctl restart interpunct-agent-websockify
for _ in $(seq 1 10); do
  sleep 1
  if selftest; then log "tunnel selftest OK"; log DONE-OK; exit 0; fi
done

journalctl -u interpunct-agent-websockify -n 5 --no-pager
log "FALLBACK: new websockify failed the selftest; starting a temporary one"
ws=$(ws_bin)
systemctl stop interpunct-agent-websockify
systemd-run --unit "agent-ws-fallback-$(date +%s)" "$ws" 127.0.0.1:8091 127.0.0.1:22
log DONE-FAILED; exit 1
