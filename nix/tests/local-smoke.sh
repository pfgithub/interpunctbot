#!/usr/bin/env bash
# Runs the built package the way nix/module.nix does, without a VM (for machines without
# KVM): a throwaway Postgres 17 with peer auth over a unix socket, migrations, then the edge
# (with the token) and the launcher behind it with the module's node flags and state dir,
# against the fake Discord (tests/harness/smoke.ts). Both run as the same user here; the
# module gives the edge its own. Must run as root (it switches to an
# unprivileged user, because Postgres refuses to run as root and peer auth needs a
# matching Unix user).
#
#   nix build .#interpunct && sudo nix/tests/local-smoke.sh [user]
#
# Exits 0 if the bot connected and answered ip!help.
set -euo pipefail

repo=$(cd "$(dirname "$0")/../.." && pwd)
user=${1:-interpunct}
pkg=$(readlink -f "$repo/result")
app=$pkg/lib/interpunct
pg=$(nix build --no-link --print-out-paths --inputs-from "$repo" nixpkgs#postgresql_17.out)
system=$(nix eval --impure --raw --expr builtins.currentSystem)
node=$(nix eval --raw "$repo#packages.$system.interpunct.nodejs")/bin/node
port=$((47000 + RANDOM % 1000))

id "$user" >/dev/null 2>&1 || { echo "create a user '$user' first (useradd -r -m $user)"; exit 2; }
work=$(mktemp -d)
chown "$user" "$work"
as() { setpriv --reuid="$user" --regid="$(id -g "$user")" --init-groups --reset-env -- env HOME="$work" PATH=/usr/bin:/bin "$@"; }
cleanup() {
  as "$pg/bin/pg_ctl" -D "$work/pgdata" stop -m immediate >/dev/null 2>&1 || true
  kill $(jobs -p) 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

mkdir -p "$work"/{sock,state,creds}
chown "$user" "$work"/{sock,state}
as "$pg/bin/initdb" -D "$work/pgdata" -U "$user" --auth-local=peer --auth-host=reject >/dev/null
as "$pg/bin/pg_ctl" -D "$work/pgdata" -l "$work/pg.log" -w start \
  -o "-k $work/sock -c listen_addresses=''" >/dev/null
as "$pg/bin/createdb" -h "$work/sock" interpunct

echo '{"owners":[],"syncSlashCommands":true}' > "$work/settings.json"

env=(
  NODE_ENV=production
  INTERPUNCT_CONFIG_FILE="$work/settings.json"
  INTERPUNCT_STATE_DIR="$work/state"
  INTERPUNCT_PG_SOCKET_DIR="$work/sock"
  INTERPUNCT_PG_DATABASE=interpunct
  INTERPUNCT_HEARTBEAT=1
  INTERPUNCT_EDGE_SOCKET_DIR="$work/edge"
  # the module's default: two bot processes, one shard each
  INTERPUNCT_BOT_PROCESSES=2
)
# the edge: the token (its credentials directory), the shards, the REST proxy
edge_env=(
  CREDENTIALS_DIRECTORY="$work/creds"
  DISCORD_API_URL="http://127.0.0.1:$port/api"
  INTERPUNCT_EDGE_SOCKET_DIR="$work/edge"
  # a shard for each bot process (the fake Discord recommends one)
  INTERPUNCT_TOTAL_SHARDS=2
)
# the module's flags (nix/node-flags.nix): `flags_of EXPR` prints the list EXPR, written with
# that file's attributes in scope, one flag per line
flags_of() {
  nix eval --raw --impure --expr \
    "with import $repo/nix/node-flags.nix; builtins.concatStringsSep \"\n\" ($1)"
}
# `paths name=path…`: the Nix attribute set permissionFlags takes
paths() {
  local arg out=""
  for arg; do out+="${arg%%=*} = [ \"${arg#*=}\" ]; "; done
  echo "{ $out}"
}
mapfile -t bot_hardening < <(flags_of bot)
mapfile -t launcher_hardening < <(flags_of launcher)
mapfile -t edge_hardening < <(flags_of edge)
# no credentials for the bot here (the module's are the optional listing tokens)
mapfile -t bot_permission < <(flags_of "permissionFlags \"bot\" $(paths app="$app" settings="$work/settings.json" state="$work/state")")
mapfile -t launcher_permission < <(flags_of 'permissionFlags "launcher" { }')
mapfile -t edge_permission < <(flags_of "permissionFlags \"edge\" $(paths app="$app" credentials="$work/creds")")
flags=("${bot_hardening[@]}" "${bot_permission[@]}")
launcher_flags=("${launcher_permission[@]}" "${launcher_hardening[@]}")
# the module socket-activates the edge; here it makes its sockets
edge_flags=(
  "${edge_hardening[@]}" "${edge_permission[@]}"
  --allow-fs-read="$work/edge" --allow-fs-write="$work/edge"
)

echo "== migrations"
(cd "$work" && as "${env[@]}" "$node" "${flags[@]}" "$app/built/src/migrate.js")
echo "== migrations again (no-op)"
(cd "$work" && as "${env[@]}" "$node" "${flags[@]}" "$app/built/src/migrate.js")

echo "== fake Discord"
NODE_PATH="$app/node_modules" "$node" --experimental-transform-types --no-warnings \
  "$repo/tests/harness/smoke.ts" "$port" "$work/creds/token" 90 &
smoke=$!
for _ in $(seq 50); do [ -s "$work/creds/token" ] && break; sleep 0.2; done
chown -R root "$work/creds"; chmod 755 "$work/creds"; chmod 644 "$work/creds/token"

echo "== edge"
mkdir -p "$work/edge"; chown "$user" "$work/edge"
(cd "$work" && as "${edge_env[@]}" "$node" "${edge_flags[@]}" "$app/built/src/edge/main.js" > "$work/edge.log" 2>&1) &
for _ in $(seq 50); do [ -S "$work/edge/gateway.sock" ] && break; sleep 0.2; done

echo "== bot"
(cd "$work" && as "${env[@]}" "$node" "${flags[@]}" "${launcher_flags[@]}" "$app/built/src/launcher.js" > "$work/bot.log" 2>&1) &
if wait $smoke; then
  sleep 2
  for shard in 0 1; do
    [ -e "$work/state/heartbeat/shard-$shard" ] || { echo "no heartbeat file for shard $shard"; exit 1; }
  done
  echo "== OK: bot ran from the Nix store against Postgres and answered"
else
  echo "== FAILED; edge and bot output:"; tail -20 "$work/edge.log"; tail -50 "$work/bot.log"; exit 1
fi
