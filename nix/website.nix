# The interpunct.info website (website/): a static folder.
#   nix build .#website   → result/ is the site (index.html, CNAME, …)
# Two steps, like `npm run website:build`:
#   docs: build the bot, run the docs examples against it through the test harness
#         (tests/scenarios/docs-examples.test.ts) and generate the pages from its code
#   site: Astro + Pagefind over website/ with those generated files
# Generated files are never committed; they only exist in builds.
{
  lib,
  buildNpmPackage,
  importNpmLock,
  nodejs_24,
  python3,
  interpunct,
}:

let
  fs = lib.fileset;

  docs = buildNpmPackage {
    pname = "interpunct-website-docs";
    version = "1.0.0";
    src = fs.toSource {
      root = ../.;
      fileset = fs.unions [
        ../package.json
        ../package-lock.json
        ../tsconfig.json
        ../vitest.config.mts
        ../index.ts
        ../bot.ts
        ../messages.ts
        ../src
        ../migrations
        ../words.json
        ../config/emojis
        ../tests
      ];
    };
    nodejs = nodejs_24;
    # the bot's own dependencies (same package-lock.json), dev dependencies included
    inherit (interpunct) npmDeps npmConfigHook;
    nativeBuildInputs = [ python3 ];
    dontNpmBuild = true;

    buildPhase = ''
      runHook preBuild
      export HOME=$TMPDIR
      # better-sqlite3 for the test harness's database, compiled against this nodejs (see package.nix)
      pushd node_modules/better-sqlite3
      node ${nodejs_24}/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js \
        rebuild --release --force_build=1 --nodedir=${nodejs_24}
      popd
      # the examples, run against the real bot (tsc happens in the harness's global setup)
      DOCS_EXAMPLES_OUT=website/src/generated/examples.json npx vitest run tests/scenarios/docs-examples.test.ts
      # the pages, from the bot's code
      node built --gen-docs website
      runHook postBuild
    '';

    installPhase = ''
      runHook preInstall
      mkdir -p $out
      cp -r website/src/content/generated $out/content
      cp -r website/src/generated $out/generated
      runHook postInstall
    '';
  };
in
buildNpmPackage {
  pname = "interpunct-website";
  version = "1.0.0";

  src = fs.toSource {
    root = ../website;
    fileset = fs.difference ../website (
      fs.unions [
        (fs.maybeMissing ../website/node_modules)
        (fs.maybeMissing ../website/dist)
        (fs.maybeMissing ../website/.astro)
        (fs.maybeMissing ../website/src/content/generated)
        (fs.maybeMissing ../website/src/generated)
      ]
    );
  };

  nodejs = nodejs_24;
  # Dependencies come straight from website/package-lock.json (each package fetched by its
  # integrity hash), so a lockfile change needs no hash update here.
  npmDeps = importNpmLock {
    npmRoot = fs.toSource {
      root = ../website;
      fileset = fs.unions [
        ../website/package.json
        ../website/package-lock.json
      ];
    };
  };
  npmConfigHook = importNpmLock.npmConfigHook;

  preBuild = ''
    cp -r ${docs}/content src/content/generated
    cp -r ${docs}/generated src/generated
    chmod -R u+w src/content/generated src/generated
  '';
  # astro build + pagefind. The link checker (website/scripts/check-links.mjs) isn't run here:
  # it also reads the bot's source next to website/, so it runs in CI (npm run website:build).
  npmBuildScript = "build";
  env.ASTRO_TELEMETRY_DISABLED = "1";

  installPhase = ''
    runHook preInstall
    cp -r dist $out
    runHook postInstall
  '';

  passthru = { inherit docs; };

  meta.description = "interpunct.info, the inter·punct bot's website";
}
