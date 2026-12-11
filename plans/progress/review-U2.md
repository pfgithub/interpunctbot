# Review of U2: TypeScript 5.9 → 7, vitest and `@vitest/coverage-v8` 4 → 5

Reviewed `claude/cleanup-U2` at `7d64005` against `main` (merge base `8d9708e`). Review branch: `claude/cleanup-U2-review`. All checks ran on Node 24.22.3 (nixpkgs) and Postgres 17.12.

## Verdict

- **`claude/cleanup-U2` as submitted: WORSE than `main`.** The vitest 5 half is fine. The TypeScript 7 half adds a second compiler, and the two read the same tsconfig differently: the type-check (TS 7) and eslint's type info (TS 5.9) resolve modules with different algorithms and load different `@types`. The gain is about 8 s per lint run. TS 7.1, which typescript-eslint is already wired for, is at RC.
- **`claude/cleanup-U2-review`: BETTER than `main`.** It is U2 with the two TS 7 commits reverted: vitest 5, `@vitest/coverage-v8` 5, and the tests tsconfig `rootDir`, all on one TypeScript (5.9.3).

## Must-fix

1. **Defer TypeScript 7 until typescript-eslint supports its API (7.1).** Done on the review branch. It reverts `8217e03` (dependabot ignore) and `75ac37a` (the `typescript-7` alias, scripts by path, harness and demo build). `83ada51` (tests `rootDir: ".."`) stays: it is valid for 5.9, and TS 7 will need it.

There is nothing else to fix. When TS 7 comes back (7.1 stable), its task should first make the tsconfig's module resolution explicit and node-accurate (see finding 1). Doing that inside a compiler swap would change type resolution silently.

## Findings

### 1. Two TypeScript versions disagree about module resolution and `types` (why deferral wins)

The root tsconfig sets `module: commonjs` and no `moduleResolution`. TS 5.9 resolves that as `node10`. TS 7 removed `node10` and falls back to `bundler`. `bundler` reads `exports` maps but without the `node` condition. `--listFiles` of the root project under each compiler:

| file                                                                                              | TS 5.9 (eslint)                | TS 7 (type-check)                                      |
| ------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------ |
| `@discordjs/rest` types                                                                           | `dist/index.d.ts` (Node build) | `dist/web.d.ts` (the `default`, i.e. non-Node, export) |
| `@types/ws`, `@types/chai`, `@types/estree`, `@types/istanbul-*`, `@types/json-schema` and others | loaded (all `@types`)          | not loaded (`types` defaults to `[]`)                  |

Today none of this changes a result. `@discordjs/rest`'s `index.d.ts` and `web.d.ts` are identical, and no bot source relies on an implicit `@types` global. Both compilers pass every project (`.`, `tests`, `tools/coverage-report`, `demo`), and lint passes. But the mechanism is real:

- The type-check now checks the bot against a package's non-Node types whenever a dependency ships different types under `node` and `default`, while Node runs the `node` build.
- typescript-eslint's type-aware rules (`no-floating-promises`, `no-unsafe-*`, `local/no-proto-key-lookup`) see 5.9's resolution, so lint and the type-check can disagree about the same expression's type. Neither failure would point at the other compiler as the cause.
- A fix in the shared tsconfig isn't available while both compilers read it. 5.9 rejects `bundler` and `customConditions` with `module: commonjs`, and TS 7 has no `node10`. The way out (`module`/`moduleResolution` `node20` for both) is a separate decision with its own review.

Other costs, smaller:

- `node_modules/.bin/tsc`, so `npx tsc` and `npm exec tsc`, is 5.9 (checked after `npm ci`). Editors' workspace TypeScript is 5.9 too. CLAUDE.md, README.md and tests/README.md don't tell anyone to run bare `tsc`, so nothing there misleads. But an agent that runs `npx tsc --noEmit` gets the other compiler, with the other resolution, and nothing says so.
- Dependabot: the new rule stops majors of `typescript` but lets `typescript-7` through, and the rule has to be remembered and removed later. `npm ci` keeps the two consistent with the lockfile; nothing keeps them consistent with each other.
- `demo/worktree.ts` branches on which compiler a checkout has.
- The coverage report's line and statement counts change (finding 3).

Gain: all four type-check projects take 9.9 s under 5.9 and 2.1 s under TS 7. The test harness's build takes 3.2 s and 0.6 s. The suite runs for about 4 minutes either way.

Timing: `typescript@7.1.1-rc` was published on 2026-12-04, and `@typescript-eslint/typescript-estree` 8.75.0 already declares the optional `@typescript/native` peer for `>=7.1.0-beta`. The alias would live for weeks, and dropping it is then a second dependency change of the same size. `eslint-rules/no-proto-key-lookup.mjs` imports the 5.x API (`ts.TypeFlags`, `checker.getIndexInfoOfType`, `ts.isAsExpression`…). The TS 7 task will have to port it or keep a 5.x API package anyway, which is also better decided once.

### 2. The worker's claims

| claim                                                    | result                                                                                                                                              |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `built/` `.js` byte-identical apart from source maps     | **confirmed**: 209 files, the same file list, identical after the `//# sourceMappingURL=` line is dropped                                           |
| suite on SQLite                                          | **confirmed** at `7d64005`: 122 files, 1,182 passed, 1 skipped                                                                                      |
| suite on Postgres, as CI (`TEST_PG_URL`)                 | **confirmed** at `7d64005`: 121 files passed and 1 skipped, 1,183 tests passed and 1 skipped                                                        |
| lint, knip, format:check, `npm audit --audit-level=high` | pass at `7d64005` and at the review head                                                                                                            |
| demo type-check                                          | passes under both compilers (`tsc -p demo`)                                                                                                         |
| `nix build .#default`                                    | **confirmed** at `7d64005`. Nix can't read a git worktree through libgit2, so I built from a `path:` flake ref. The TS 7 `tsc` runs in the sandbox. |
| website/dist and the registration dump byte-identical    | not repeated at `7d64005`: identical `built/` JS implies an identical `--gen-docs` and registration dump. At the review head, see below.            |

The worker's report is accurate. One slip: it says typescript-eslint 8.75.0 "declares … an optional `@typescript/native` peer". The optional peer is declared by `@typescript-eslint/typescript-estree`, not by the `typescript-eslint` package.

### 3. Coverage and stack traces

- **Coverage:** no threshold is configured (`vitest.config.ts` has none), and `npm run coverage` isn't in CI. The lower line and statement totals change only the report's figures. No gate depends on them.
- **Stack traces:** production runs with `--enable-source-maps` (`nix/module.nix`), so error reports go through these maps. I resolved every token start in all 209 files through both builds' inline maps with Node's `SourceMap.findEntry`, about 301,000 positions:
    - Apart from `exports.x = x;` and `exports.x = void 0;` lines, all but 60 of 297,180 positions map to the same source line.
    - The 60 are all `this.x = x;` lines that TS emits for constructor parameter properties (for example `src/bot/framework/args.ts` `ArgError`). There TS 7 maps each assignment to a neighbouring parameter's line, one line off.
    - The synthesized `exports.f = f;` lines map to a different line, or to the previous segment.
    - Neither kind of line can throw, so error-report line numbers for real frames are unchanged.
    - With the review branch this is moot: the build is TS 5.9 again.

### 4. `tests/tsconfig.json` `rootDir` and the vite peer

- `rootDir: ".."` is right: the tests config sits in `tests/` and includes `../src`. It's noEmit, so it changes no output. Kept on the review branch, where 5.9 type-checks tests, tools and demo with it.
- vitest 5 declares `vite` (`^6.4 || ^7 || ^8`) as a peer. npm 7+ installs it as a required peer (lockfile: `node_modules/vite` 8.4.2, `"peer": true`), nothing imports `vite` directly (`vitest.config.ts` uses `vitest/config`), and knip passes. No change needed. Dependabot won't propose vite majors, but vitest's peer range drives that.

### 5. CI workflows

`test.yml` and `pages.yml` set up Node from `.nvmrc` (24) and run `npm ci` and the npm scripts. They never call `tsc` directly, so they used the TS 7 path through the scripts on the U2 branch, and they use plain `tsc` (5.9) on the review branch. The nix job uses `npmBuildScript = "build"`, the same script. No workflow change is needed either way.

## Review branch

| commit                                                        | what                                                                                                                                            |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `0d166a0` Revert "Dependabot: no major updates of typescript" | removes the ignore rule (it only existed for the alias)                                                                                         |
| `ef571da` Revert "Build and type-check with TypeScript 7"     | `typescript-7` alias, scripts, harness and demo build back to `typescript`; the lockfile loses TS 7 and its platform packages, and nothing else |

Checked at the review head:

- `npm ci`, then `npm install --package-lock-only` leaves the lockfile unchanged.
- `npx tsc -v` is 5.9.3.
- `npm run lint`, `npm run knip`, `npm run format:check` and `npm audit --audit-level=high` (0 vulnerabilities) pass.
- `nix flake check --no-build` and `nix build .#default` pass.
- Suite on SQLite: 122 files, 1,182 passed, 1 skipped. On Postgres 17: 121 files passed and 1 skipped, 1,183 tests passed and 1 skipped.
- `built/` is byte-identical to `main`'s, source maps included: 209 files, the same file list. So the registration dump is identical too.
- `npm run website:build` passes (252 pages, links OK), and `website/dist` is byte-identical to `main`'s.
