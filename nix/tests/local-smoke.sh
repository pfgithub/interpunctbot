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
)
# the edge: the token (its credentials directory), the shards, the REST proxy
edge_env=(
  CREDENTIALS_DIRECTORY="$work/creds"
  DISCORD_API_URL="http://127.0.0.1:$port/api"
  INTERPUNCT_EDGE_SOCKET_DIR="$work/edge"
)
# the module's flags, from nix/node-flags.json: `hardening KEY` prints .KEY, `permission KEY
# name=path…` prints .permission.KEY with its {name} placeholders filled in as nix/module.nix does
hardening() { "$node" -p "require('$repo/nix/node-flags.json').$1.join('\n')"; }
permission() {
  "$node" -e '
    const [key, ...given] = process.argv.slice(2);
    const paths = new Map();
    for (const g of given) {
      const i = g.indexOf("=");
      paths.set(g.slice(0, i), [...(paths.get(g.slice(0, i)) ?? []), g.slice(i + 1)]);
    }
    for (const flag of require(process.argv[1]).permission[key]) {
      const m = /^(.*)\{([a-z]+)\}(.*)$/.exec(flag);
      if (!m) console.log(flag);
      else for (const p of paths.get(m[2]) ?? []) console.log(m[1] + p + m[3]);
    }' "$repo/nix/node-flags.json" "$@"
}
mapfile -t bot_hardening < <(hardening bot)
mapfile -t launcher_hardening < <(hardening launcher)
mapfile -t edge_hardening < <(hardening edge)
# no credentials for the bot here (the module's are the optional listing tokens)
mapfile -t bot_permission < <(permission bot app="$app" settings="$work/settings.json" state="$work/state")
mapfile -t launcher_permission < <(permission launcher)
mapfile -t edge_permission < <(permission edge app="$app" credentials="$work/creds")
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
  ls "$work/state/heartbeat" | grep -q shard-0 || { echo "no heartbeat file"; exit 1; }
  echo "== OK: bot ran from the Nix store against Postgres and answered"
else
  echo "== FAILED; edge and bot output:"; tail -20 "$work/edge.log"; tail -50 "$work/bot.log"; exit 1
fi
