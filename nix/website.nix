# The interpunct.info website (website/): a static folder. The pages are generated from
# the bot's code and committed (npm run docs:gen), so this only runs the Astro build.
#   nix build .#website   → result/ is the site (index.html, CNAME, …)
{ lib, buildNpmPackage, nodejs_24 }:

buildNpmPackage {
  pname = "interpunct-website";
  version = "1.0.0";

  src = lib.fileset.toSource {
    root = ../website;
    fileset = lib.fileset.difference ../website (lib.fileset.unions [
      (lib.fileset.maybeMissing ../website/node_modules)
      (lib.fileset.maybeMissing ../website/dist)
      (lib.fileset.maybeMissing ../website/.astro)
    ]);
  };

  nodejs = nodejs_24;
  # Update after website/package-lock.json changes: set to lib.fakeHash, build, copy the hash from the error.
  npmDepsHash = "sha256-b3xFJLr9+B09rlnWX3UXzGB7FEc/kPOTSzaf4UTPW1Q=";

  # astro build, then the link checker (it also reads ../src for the URLs the bot sends,
  # which isn't in this source; that part runs in CI instead)
  npmBuildScript = "build";
  env.ASTRO_TELEMETRY_DISABLED = "1";

  installPhase = ''
    runHook preInstall
    cp -r dist $out
    runHook postInstall
  '';

  meta.description = "interpunct.info, the inter·punct bot's website";
}
