# interpunct-deploy: the server side of the GitHub Actions deploy (.github/workflows/deploy.yml).
# Installed by nix/deploy.nix, which puts the settings (INTERPUNCT_DEPLOY_*) in front of this.
#
#   interpunct-deploy receive     the SSH forced command (via sudo): reads a .tar.gz of the
#                                 source from stdin, unpacks it, starts the deploy in a
#                                 transient systemd unit and streams its log back
#   interpunct-deploy run DIR REV that unit: build, dump the database, switch, health check,
#                                 roll back on failure (restoring the dump if migrations ran)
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
# SHARDS_FRESH SINCE: are all shards' gateways ready since then (services.interpunct's
# shardsFreshCommand); empty without services.interpunct, which turns the health check off
SHARDS_FRESH=${INTERPUNCT_DEPLOY_SHARDS_FRESH?}
MAX_BYTES=${INTERPUNCT_DEPLOY_MAX_BYTES:?}
KEEP=${INTERPUNCT_DEPLOY_KEEP:?}
# the bot's local Postgres database; empty without one (no dump, no restore)
DB=${INTERPUNCT_DEPLOY_DB?}
DUMP="$STATE/db-before-deploy.dump"
UNIT=interpunct-deploy-run

log() { echo "[$(date -u +%H:%M:%S)] $*"; }
# record REV SYSTEM RESULT: a line in the history of every attempt
record() { echo "$(date -u +%FT%TZ) $*" >> "$STATE/history"; }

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

# Healthy since $1 (epoch s): both services active and every shard's gateway ready since then.
healthy_since() {
  systemctl is-active -q interpunct.service || return 1
  # the edge (token, shards, REST proxy); socket-activated, so active once the bot connected
  systemctl is-active -q interpunct-edge.service || return 1
  "$SHARDS_FRESH" "$1" > /dev/null
}

wait_healthy() {
  local since=$1 deadline=$(($(date +%s) + HEALTH_TIMEOUT))
  if [ -z "$SHARDS_FRESH" ]; then log "health check off (services.interpunct not enabled)"; return 0; fi
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if healthy_since "$since"; then return 0; fi
    sleep 5
  done
  return 1
}

pg() { runuser -u postgres -- "$@"; }
# the migrations the database has run, one name a line
migrations_ran() { pg psql -tA -d "$DB" -c "select name from knex_migrations order by name" 2>/dev/null || true; }

# The database as it is before the switch: a dump, and the migrations it has run. A failed dump
# stops the deploy, since a rollback after new migrations would have nothing to go back to.
dump_db() {
  [ -n "$DB" ] || { log "no local database: no dump"; return 0; }
  MIGRATIONS_BEFORE=$(migrations_ran)
  log "dumping the database to $DUMP"
  rm -f "$DUMP.tmp"
  (umask 077; pg pg_dump -Fc "$DB" > "$DUMP.tmp") && mv "$DUMP.tmp" "$DUMP"
}

# Before switching back: if the new system ran migrations, the previous code may not work on
# what they left, so the database goes back to the dump (what was written since the switch is
# lost; the dump stays for a look). Without new migrations, nothing to do.
restore_db() {
  [ -n "$DB" ] || return 0
  if [ "$(migrations_ran)" = "$MIGRATIONS_BEFORE" ]; then
    log "no migrations ran: the database stays as it is"; return 0
  fi
  log "migrations ran: restoring the database from $DUMP"
  systemctl stop interpunct.service
  pg dropdb --force --if-exists "$DB" \
    && pg createdb -O interpunct "$DB" \
    && pg pg_restore -d "$DB" --no-owner --no-privileges --role=interpunct --exit-on-error < "$DUMP"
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
    record "$rev" - build-failed
    return 1
  fi
  new=$(echo "$new" | tail -n 1)
  if [ ! -x "$new/bin/switch-to-configuration" ]; then
    log "the build gave no NixOS system ($new)"
    record "$rev" "$new" build-failed
    return 1
  fi
  log "built $new"

  if ! dump_db; then
    log "database dump FAILED: nothing was changed"
    record "$rev" "$new" dump-failed
    return 1
  fi

  since=$(date +%s)
  log "switching ($SWITCH_ACTION)"
  if ! activate "$new"; then
    log "switch FAILED"
  elif ! wait_healthy "$since"; then
    log "health check FAILED within ${HEALTH_TIMEOUT}s"
  else
    log "healthy: interpunct.service and interpunct-edge.service active, every shard connected"
    echo "$rev" > "$STATE/current-rev"
    record "$rev" "$new" ok
    journalctl -u interpunct.service --since "@$since" -n 20 -o cat --no-pager || true
    RESULT=ok
    log "deployed $rev"
    return 0
  fi

  journalctl -u interpunct.service --since "@$since" -n 40 -o cat --no-pager || true
  log "rolling back to $prev"
  if ! restore_db; then
    log "restoring the database FAILED: the dump is $DUMP (runbook: Restores)"
    RESULT=rolled-back-unhealthy
    record "$rev" "$new" "$RESULT"
    return 1
  fi
  since=$(date +%s)
  # the restore stopped the bot, which switching back only restarts if its unit changed
  if activate "$prev" && systemctl start interpunct.service && wait_healthy "$since"; then
    log "rolled back; the previous system is healthy"
    RESULT=rolled-back
  else
    log "rolled back, but the bot is STILL UNHEALTHY: check the server"
    RESULT=rolled-back-unhealthy
  fi
  record "$rev" "$new" "$RESULT"
  return 1
}

case "${1:-}" in
  receive) receive ;;
  run) shift; run "$@" ;;
  *) echo "usage: interpunct-deploy receive | run DIR REV" >&2; exit 2 ;;
esac
