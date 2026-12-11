# The bot as a Nix package. Layout of the output:
#   $out/lib/interpunct/            app root (package.json, built/, node_modules/, migrations/,
#                                   words.json, src/bot/features/games/goi.json, config/emojis/)
#   $out/bin/interpunct             the launcher (src/launcher.ts)
#   $out/bin/interpunct-shard       one bot process without the launcher (development)
#   $out/bin/interpunct-migrate     run knex migrations and exit
# The app reads its files relative to its own location (src/paths.ts) and writes only to
# INTERPUNCT_STATE_DIR, so it runs from the read-only store.
{
  lib,
  buildNpmPackage,
  importNpmLock,
  nodejs_24,
  nodejs-slim_24,
  python3,
  makeWrapper,
}:

let
  fs = lib.fileset;
  root = ../.;
  packageJson = lib.importJSON ../package.json;
in
buildNpmPackage {
  pname = "interpunct";
  # package.json's version, which isn't bumped: a deploy is identified by its commit
  inherit (packageJson) version;

  src = fs.toSource {
    inherit root;
    fileset = fs.unions [
      ../package.json
      ../package-lock.json
      ../tsconfig.json
      ../index.ts
      ../bot.ts
      ../messages.ts
      ../src
      ../migrations
      ../words.json
      ../config/emojis
    ];
  };

  nodejs = nodejs_24;
  # Dependencies come straight from package-lock.json (each package fetched by its integrity
  # hash), so a lockfile change needs no hash update here.
  npmDeps = importNpmLock {
    package = packageJson;
    packageLock = lib.importJSON ../package-lock.json;
  };
  npmConfigHook = importNpmLock.npmConfigHook;

  # node-gyp needs python; better-sqlite3 is compiled from source (see postBuild)
  nativeBuildInputs = [
    python3
    makeWrapper
  ];

  npmBuildScript = "build"; # tsc

  # better-sqlite3 (SQLite for development and tests; production uses pg) ships prebuilt
  # glibc binaries for every platform, and package.json's allowScripts skips its install
  # script. Compile it here against this nodejs instead, like any other Nix package;
  # lib/binding.js prefers build/Release over prebuilds/.
  postBuild = ''
    pushd node_modules/better-sqlite3
    node ${nodejs_24}/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js \
      rebuild --release --force_build=1 --nodedir=${nodejs_24}
    popd
  '';

  installPhase = ''
    runHook preInstall

    npm prune --omit=dev --no-audit --no-fund --ignore-scripts

    app=$out/lib/interpunct
    mkdir -p $app $out/bin
    cp -r package.json built node_modules migrations words.json $app/
    mkdir -p $app/src/bot/features/games $app/config
    cp src/bot/features/games/goi.json $app/src/bot/features/games/
    cp -r config/emojis $app/config/

    # native build leftovers (object files, gyp config, node-gyp) would pull python,
    # the node sources and the npm cache into the runtime closure
    bs=$app/node_modules/better-sqlite3
    mv $bs/build/Release/better_sqlite3.node $TMPDIR/
    rm -rf $bs/build $bs/prebuilds $bs/deps $bs/src
    mkdir -p $bs/build/Release && mv $TMPDIR/better_sqlite3.node $bs/build/Release/
    find $app/node_modules -name '*.mk' -delete
    find $app/node_modules -type d -name node-gyp -prune -exec rm -rf {} +
    find $app/node_modules -xtype l -delete
    # npmConfigHook pointed node_modules CLI shebangs at the build node (with npm); nothing
    # runs them in production, so don't let them pull it into the runtime closure
    grep -rlZ --binary-files=without-match '^#!${nodejs_24}/bin/' $app/node_modules \
      | xargs -0 -r sed -i '1s|^#!${nodejs_24}/bin/|#!/usr/bin/env |'

    makeWrapper ${nodejs-slim_24}/bin/node $out/bin/interpunct \
      --add-flags "$app/built/src/launcher.js"
    makeWrapper ${nodejs-slim_24}/bin/node $out/bin/interpunct-shard \
      --add-flags "$app/built/index.js"
    makeWrapper ${nodejs-slim_24}/bin/node $out/bin/interpunct-migrate \
      --add-flags "$app/built/src/migrate.js"

    runHook postInstall
  '';

  # runtime node (no npm); the module runs it with hardening flags
  passthru.nodejs = nodejs-slim_24;

  # see the shebang note in installPhase
  dontPatchShebangs = true;

  meta = {
    description = "inter·punct, a Discord bot";
    license = lib.licenses.mit;
    mainProgram = "interpunct";
    platforms = lib.platforms.linux;
  };
}
