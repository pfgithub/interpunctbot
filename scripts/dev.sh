#!/usr/bin/env bash
# Run the bot in development: the edge (src/edge, it gets the token from $DISCORD_TOKEN) and
# one bot process behind it, connected over unix sockets in a temporary directory. The bot
# itself never gets the token. Runs what's in built/ (npm run build).
#
#   npm run build && DISCORD_TOKEN=... scripts/dev.sh
set -euo pipefail
: "${DISCORD_TOKEN:?set DISCORD_TOKEN to the bot token}"
cd "$(dirname "$0")/.."
dir=$(mktemp -d)
# nix/node-flags.json: production's hardening flags (the bot process runs without
# --disallow-code-generation-from-strings, which better-sqlite3 needs)
mapfile -t edge_flags < <(node -p "require('./nix/node-flags.json').edge.join('\n')")
mapfile -t bot_flags < <(node -p "require('./nix/node-flags.json').bot.join('\n')")
INTERPUNCT_EDGE_SOCKET_DIR="$dir" node "${edge_flags[@]}" built/src/edge/main.js &
edge=$!
trap 'kill $edge 2>/dev/null; rm -rf "$dir"' EXIT
until [ -S "$dir/gateway.sock" ]; do
  kill -0 $edge 2>/dev/null || exit 1
  sleep 0.2
done
env -u DISCORD_TOKEN INTERPUNCT_EDGE_SOCKET_DIR="$dir" node "${bot_flags[@]}" built/src/bot/main.js
