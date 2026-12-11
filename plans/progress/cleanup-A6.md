# Cleanup A6: Nix, CI and website hygiene

Branch `claude/cleanup-A6`. Scope: `nix/`, `flake.nix`, `.github/workflows/` (not `test.yml`), `website/` (not `src/docs/`).

## How the changes were checked

I installed Nix in the VM (single-user, nixpkgs from `flake.lock`) and checked each Nix change by **derivation identity**: before and after every commit I evaluated the `.drvPath` of the host's `system.build.toplevel`, both packages, the devShell, the `host` and `monitoring-rules` checks, and the three VM tests. The VM tests embed `self` (the whole repository), so any commit changes their hash. For those I used an evaluation with `self`'s store path pinned (`builtins.getFlake` with `outPath` overridden). Every Nix commit leaves all of these unchanged. The website derivation changes only through the two website commits.

I did **not** run the VM tests: this VM has no `/dev/kvm`. Since the derivations are identical, they would build and run exactly as before. `npm test`, `npm run lint`, `npm run knip`, `npm run format:check` and `npm run website:build` (docs examples and link checker included) all pass on the final commit.

## What changed

1. **Dead code** (deadnix): unused `optionalString`, `lib` and `config` arguments. Also removed:
    - the three `mkRemovedOptionModule` shims (`services.interpunct.{shards,totalShards,edge.enable}`); nothing sets those options.
    - a second import of `profiles/qemu-guest.nix` in `configuration.nix` (`hardware-configuration.nix` already imports it).
    - the fake-Discord derivation that was duplicated in `tests/vm.nix` and `tests/deploy.nix`. It is now `nix/tests/fake-discord.nix`.
2. **`flake-update.yml` was broken**: it built `.#checks.x86_64-linux.host-test`, which was removed along with the test host (5d480d1). Every monthly run would have failed at `nix build` and never pushed its branch. I removed it, and the comments now say "the host configuration" (there is only one).
3. **Stale comments**:
    - metrics ports and `memoryMax` are per bot process, not per shard
    - the Nix website build doesn't run the link checker (CI does)
    - `astro.config.mjs` named the old `src/content/docs` folder
    - the runbook has no "step 8"
    - one history-style "no longer"
    - two over-long lines rewrapped
4. **`check-links.mjs`** parsed `bot-pages.json` twice; now it reads it once.
5. **`nix fmt`**: `formatter = pkgs.nixfmt-tree` (treefmt + nixfmt over tracked `.nix` files). All Nix files are formatted in one formatting-only commit, which is listed in `.git-blame-ignore-revs`. **If the branch is rebased or squashed, that hash must be updated.**
6. **Duplication and names**:
    - Prometheus and Alertmanager ports are named (`prometheusPort`, `alertmanagerPort`) instead of six `9090`/`9093` literals.
    - The edge's socket units are built from one list `edgeSocketNames = [ "rest" "gateway" ]` instead of `removePrefix` three times.
    - `hardening` is renamed `botHardening`; the module header pointed at a "Hardening" section that didn't exist.

One file outside the task's paths: `.git-blame-ignore-revs` (one appended entry).

## Found, not changed (suggestions)

- **`nix/package.nix`: `$out/bin/interpunct` is broken.** It wraps `built/src/shardmanager.js`, which no longer exists, and it is the package's `mainProgram`, so `nix run .#interpunct` fails. `bin/interpunct-shard` runs `built/index.js` on its own, which presumably only works behind an edge. The module doesn't use either wrapper (it runs `node` directly). Fix: point `bin/interpunct` at `built/src/launcher.js` (and probably drop `interpunct-shard`). I left it because it changes the package's store path, so production's units would restart on the next deploy. The header comment in `package.nix` still describes the old layout.
- **`src/metrics.ts` header** (not my files) still says "one port per shard process … targets from totalShards". It is per bot process now.
- **No CI evaluates the Nix code on push.** Only the monthly `flake-update.yml` builds anything. A cheap job for `test.yml` (A1's file): `nix eval .#checks.x86_64-linux.host` plus `nix fmt -- --ci` would catch evaluation errors and formatting drift before a deploy.
- **`flake-update.yml` doesn't build `vm-monitoring`, `monitoring-rules` or `website`**, so a nixpkgs bump that breaks monitoring (e.g. Grafana's plugin packaging) is only found at deploy time. I'd add them to its build list (the monitoring VM test needs KVM, which the runners have).
- **`nix/tests/local-smoke.sh`** says "keep in sync with nodeFlags", but it lacks `--enable-source-maps` and the `%d` credentials read. This only matters for the manual smoke test.
- **`interpunct-heartbeat.service` hardening** is a smaller set than `commonHardening` (no `ProtectProc`, `RestrictNamespaces`, `SystemCallArchitectures`, …). It could reuse most of it. This is a security setting, so I left it as is.
- **Website:** `public/manifest.json` has `"name": "App"`, a favicon-generator default; it should probably be "inter·punct". There are also many legacy icon sizes that no page references. They were kept on purpose in p5 (`plans/progress/p5-docs.md`), so I left them.
- `monitoring.nix`'s memory-budget comment assumes "8 GB host, 10 shards". I couldn't verify that from the repository.
- `configuration.nix`: `interpunct.deploy.authorizedKeys` is still the empty placeholder, so the Deploy workflow can't deploy until the owner adds the key. This is already known (runbook).
