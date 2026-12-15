# interpunct-deploy: the server side of the GitHub Actions deploy (.github/workflows/deploy.yml).
# Installed by nix/deploy.nix, which puts the settings (INTERPUNCT_DEPLOY_*) in front of this.
#
#   interpunct-deploy receive     the SSH forced command (via sudo): reads a .tar.gz of the
#                                 source from stdin, unpacks it, starts the deploy in a
#                                 transient systemd unit and streams its log back
#   interpunct-deploy run DIR REV that unit: build, switch, health check, roll back on failure
#
# The deploy itself runs in its own systemd unit, so a dropped SSH connection can't stop it
# half-way; the fixed unit name means two deploys never overlap.
set -euo pipefail

STATE=${INTERPUNCT_DEPLOY_STATE:?}
FLAKE_ATTR=${INTERPUNCT_DEPLOY_FLAKE_ATTR:?}
BUILD=${INTERPUNCT_DEPLOY_BUILD:?}             # BUILD <src dir> prints the system's store path
# deploy.nix sets every one, from its options (their defaults are there)
SWITCH_ACTION=${INTERPUNCT_DEPLOY_SWITCH_ACTION:?}
HEALTH_TIMEOUT=${INTERPUNCT_DEPLOY_HEALTH_TIMEOUT:?}
HEALTH_CHECK=${INTERPUNCT_DEPLOY_HEALTH_CHECK:?}
MAX_BYTES=${INTERPUNCT_DEPLOY_MAX_BYTES:?}
KEEP=${INTERPUNCT_DEPLOY_KEEP:?}
HEARTBEAT_DIR=${INTERPUNCT_DEPLOY_HEARTBEAT_DIR:?}  # the bot's (services.interpunct.stateDir)
UNIT=interpunct-deploy-run

log() { echo "[$(date -u +%H:%M:%S)] $*"; }

receive() {
  mkdir -p "$STATE/src"
  local ts dir rev start status
  ts=$(date -u +%Y%m%dT%H%M%SZ)
  dir="$STATE/src/$ts"
  if systemctl is-active -q "$UNIT"; then
    log "another deploy is running (systemctl status $UNIT); try again later"; exit 75
  fi

  # at most MAX_BYTES of input: a bigger upload is refused, not truncated
  head -c "$((MAX_BYTES + 1))" > "$dir.tar.gz"
  if [ "$(stat -c %s "$dir.tar.gz")" -gt "$MAX_BYTES" ]; then
    rm -f "$dir.tar.gz"; log "upload larger than $MAX_BYTES bytes, refused"; exit 1
  fi
  if [ ! -s "$dir.tar.gz" ]; then
    rm -f "$dir.tar.gz"; log "nothing received on stdin (expected a .tar.gz of the source)"; exit 1
  fi
  mkdir -m 700 "$dir"
  if ! tar -xzf "$dir.tar.gz" -C "$dir" --no-same-owner --no-same-permissions; then
    rm -rf "$dir" "$dir.tar.gz"; log "not a valid .tar.gz"; exit 1
  fi
  rm -f "$dir.tar.gz"
  rev=$(head -c 64 "$dir/.deploy-rev" 2>/dev/null | tr -d '[:space:]' || true)
  [[ $rev =~ ^[0-9a-f]{7,40}$ ]] || rev=unknown
  log "received the source of $rev ($(du -sh "$dir" | cut -f1))"

  # keep the newest KEEP source trees (the deployed one among them)
  find "$STATE/src" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort -r | tail -n +"$((KEEP + 1))" \
    | while read -r old; do rm -rf "${STATE:?}/src/$old"; done

  start=$(date +%s)
  if ! systemd-run --unit "$UNIT" --collect --description "inter·punct deploy of $rev" \
      --property Type=exec --quiet "$0" run "$dir" "$rev"; then
    log "could not start the deploy unit (another deploy running?)"; exit 75
  fi
  journalctl -u "$UNIT" --since "@$start" -f -o cat --no-pager &
  local follower=$!
  sleep 1
  while systemctl is-active -q "$UNIT" || [ "$(systemctl show -P ActiveState "$UNIT" 2>/dev/null)" = activating ]; do
    sleep 2
  done
  sleep 2; kill "$follower" 2>/dev/null || true; wait "$follower" 2>/dev/null || true
  status=$(cat "$dir/.deploy-result" 2>/dev/null || echo "no result (the deploy unit died)")
  echo "DEPLOY-RESULT: $status"
  [ "$status" = ok ]
}

# All shards' heartbeat files written since $1 (epoch s) while interpunct.service is active.
# Each shard writes its file when its gateway is ready and every 30 s after (src/bot/connection.ts).
healthy_since() {
  local since=$1 shards i f
  systemctl is-active -q interpunct.service || return 1
  # the edge (token, shards, REST proxy); socket-activated, so active once the bot connected
  systemctl is-active -q interpunct-edge.service || return 1
  # the bot writes the shard count it got from the edge next to the heartbeats
  shards=$(cat "$HEARTBEAT_DIR/shard-count" 2>/dev/null || true)
  [[ $shards =~ ^[0-9]+$ ]] || return 1
  for ((i = 0; i < shards; i++)); do
    f=$HEARTBEAT_DIR/shard-$i
    [ -f "$f" ] && [ "$(stat -c %Y "$f")" -ge "$since" ] || return 1
  done
}

wait_healthy() {
  local since=$1 deadline=$(($(date +%s) + HEALTH_TIMEOUT))
  if [ "$HEALTH_CHECK" != 1 ]; then log "health check off (services.interpunct not enabled)"; return 0; fi
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if healthy_since "$since"; then return 0; fi
    sleep 5
  done
  return 1
}

activate() { # activate <system>: make it the current generation and switch to it
  nix-env -p /nix/var/nix/profiles/system --set "$1" && "$1/bin/switch-to-configuration" "$SWITCH_ACTION"
}

run() {
  local dir=$1 rev=$2 prev new since
  # globals: the EXIT trap runs after this function's locals are gone
  RESULT=failed RESULT_FILE="$dir/.deploy-result"
  trap 'echo "$RESULT" > "$RESULT_FILE"' EXIT
  prev=$(readlink -f /run/current-system)
  log "deploying $rev as .#$FLAKE_ATTR; the current system is $prev"

  log "building"
  if ! new=$("$BUILD" "$dir"); then
    log "build FAILED: nothing was changed"
    echo "$(date -u +%FT%TZ) $rev - build-failed" >> "$STATE/history"
    return 1
  fi
  new=$(echo "$new" | tail -n 1)
  if [ ! -x "$new/bin/switch-to-configuration" ]; then
    log "the build gave no NixOS system ($new)"
    echo "$(date -u +%FT%TZ) $rev $new build-failed" >> "$STATE/history"
    return 1
  fi
  log "built $new"

  since=$(date +%s)
  log "switching ($SWITCH_ACTION)"
  local switched=1
  activate "$new" || switched=0
  if [ "$switched" = 1 ] && wait_healthy "$since"; then
    log "healthy: interpunct.service active and every shard connected"
    echo "$rev" > "$STATE/current-rev"
    echo "$(date -u +%FT%TZ) $rev $new ok" >> "$STATE/history"
    journalctl -u interpunct.service --since "@$since" -n 20 -o cat --no-pager || true
    RESULT=ok
    log "deployed $rev"
    return 0
  fi

  if [ "$switched" = 1 ]; then log "health check FAILED within ${HEALTH_TIMEOUT}s"; else log "switch FAILED"; fi
  journalctl -u interpunct.service --since "@$since" -n 40 -o cat --no-pager || true
  log "rolling back to $prev"
  since=$(date +%s)
  if activate "$prev" && wait_healthy "$since"; then
    log "rolled back; the previous system is healthy"
    RESULT=rolled-back
  else
    log "rolled back, but the bot is STILL UNHEALTHY: check the server"
    RESULT=rolled-back-unhealthy
  fi
  echo "$(date -u +%FT%TZ) $rev $new $RESULT" >> "$STATE/history"
  return 1
}

case "${1:-}" in
  receive) receive ;;
  run) shift; run "$@" ;;
  *) echo "usage: interpunct-deploy receive | run DIR REV" >&2; exit 2 ;;
esac
