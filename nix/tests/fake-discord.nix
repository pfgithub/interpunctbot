# The fake Discord (sim/) for the VM tests: sim/ and the bot's sources it imports (src/), next
# to the bot's node_modules, so their ESM imports (ws, discord-api-types) resolve. Run with
# node --experimental-transform-types: sim/bin/smoke.ts, sim/bin/serve.ts.
{ pkgs, self }:

let
  pkg = self.packages.${pkgs.stdenv.hostPlatform.system}.interpunct;
in
pkgs.runCommand "interpunct-fake-discord" { } ''
  mkdir -p $out
  cp -r ${self}/sim $out/sim
  cp -r ${self}/src $out/src
  ln -s ${pkg}/lib/interpunct/node_modules $out/node_modules
''
