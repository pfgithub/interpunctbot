# The fake Discord (tests/harness) for the VM tests: the harness next to the bot's
# node_modules, so its ESM imports (ws, discord-api-types) resolve.
{ pkgs, self }:

let
  pkg = self.packages.${pkgs.stdenv.hostPlatform.system}.interpunct;
in
pkgs.runCommand "interpunct-fake-discord" { } ''
  mkdir -p $out
  cp -r ${self}/tests/harness $out/harness
  ln -s ${pkg}/lib/interpunct/node_modules $out/node_modules
''
