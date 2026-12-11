# Cleanup U2: TypeScript 5.9 → 7, vitest and `@vitest/coverage-v8` 4 → 5

Branch `claude/cleanup-U2`, cut from `main` at `8d9708e`. All checks run on Node 24.22.3 (the `.nvmrc` major; the container's own node is 22, so Node 24 came from the flake's nixpkgs).

## What's published (npm, 2026-12-11)

| package               | latest stable | other tags                           | used                      |
| --------------------- | ------------- | ------------------------------------ | ------------------------- |
| `typescript`          | 7.0.2         | 7.1.0-beta, 7.1.1-rc, next 7.2.0-dev | 7.0.2 (as `typescript-7`) |
| `vitest`              | 5.1.2         | 5.2.0-beta.2                         | 5.1.2                     |
| `@vitest/coverage-v8` | 5.1.2         | 5.2.0-beta.2                         | 5.1.2                     |
| `typescript-eslint`   | 8.75.0        |                                      | unchanged                 |

TypeScript 7 (the Go port) ships as the `typescript` package itself. Its binary is still called `tsc`. `@typescript/native-preview` and its `tsgo` binary were only the preview, and that package stopped at a July dev build. No prereleases are used.

## The decision: TypeScript 7 builds and type-checks; 5.9 stays for eslint

TypeScript 7.0 ships no JS API. Its `exports` has only `typescript/unstable/*`, and the 7.0 announcement says the new API is planned for 7.1. typescript-eslint 8.75.0 declares `typescript: >=4.8.4 <6.1.0`, plus an optional `@typescript/native` peer for `>=7.1.0-beta`. 7.1 isn't stable yet. `eslint-rules/no-proto-key-lookup.mjs` also imports the TS API.

So I took the first option: keep `typescript` 5.9.3 for typescript-eslint and `eslint-rules/`, and add TypeScript 7 as the alias `typescript-7` (`npm:typescript@^7.0.2`) for the build and the type-check. knip doesn't use the TS API (it parses with oxc) and needs nothing.

Both packages declare a `tsc` bin. Which one `node_modules/.bin/tsc` links to depends on npm's install order, so nothing relies on it. These call `node node_modules/typescript-7/bin/tsc` by path:

- the scripts `build`, `dev`, `typecheck` and `docs:gen`
- the test harness's build (`tests/harness/global-setup.ts`)
- the demo's build (`demo/worktree.ts`). It uses `typescript-7` when the checkout has it and falls back to `typescript` for refs from before this change, so before/after demos of old refs still build.

Dependabot now ignores major updates of `typescript`, since a major past 6.0 would break typescript-eslint. `typescript-7` gets its updates as usual.

When typescript-eslint supports a stable 7.x API (7.1), drop the alias and the 5.9 package, and go back to plain `tsc`.

## Commits

| commit                                                   | what                                                                                          |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `83ada51` tests tsconfig: rootDir is the repository root | config adaptation; also valid for 5.9 (checked with 5.9: tests/demo/tools type-check, eslint) |
| `75ac37a` Build and type-check with TypeScript 7         | the upgrade: `typescript-7` alias, scripts, harness and demo build                            |
| `8217e03` Dependabot: no major updates of typescript     | config                                                                                        |
| `011056c` vitest and @vitest/coverage-v8 4 → 5           | the upgrade; no config or test change needed                                                  |

No code fixes were needed. TypeScript 7 reports no new type errors in the bot, the tests, the tools or the demo.

## Breaking changes and how each was handled

### TypeScript 7 (and what 6.0 deprecated, which 7.0 removes)

| change                                                                                                                                                       | effect here                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No JS API in 7.0                                                                                                                                             | 5.9 kept for typescript-eslint and `eslint-rules/` (above)                                                                                                                                                                                                                                                                                                      |
| `rootDir` defaults to the tsconfig's directory, and files outside it are an error (TS6059)                                                                   | `tests/tsconfig.json` (and so `tools/coverage-report` and `demo`, which extend it) sets `"rootDir": ".."`. These configs are noEmit. The root tsconfig needs nothing: its inputs already have the root as their common directory, so `built/` has the same layout.                                                                                              |
| `moduleResolution` `node`/`node10`/`classic` removed. The default for `module: commonjs` is now `bundler`                                                    | The root config sets neither, so TS 7 resolves with `bundler` and 5.9 (eslint) with `node10`. Both resolve every import the same way: TS 7 reports no errors, and the emitted JS is identical. I didn't set it explicitly. TS 5.9 rejects `bundler` with `module: commonjs`, and eslint reads the same tsconfig.                                                |
| `types` defaults to `[]`                                                                                                                                     | The root config has no `types`. The node globals still come in through the `node:*` imports, so there are no errors and no change. `tests/tsconfig.json` already lists `["node"]`.                                                                                                                                                                              |
| `strict` and `esModuleInterop` default to true, and `esModuleInterop`/`allowSyntheticDefaultImports` can't be false                                          | already true here                                                                                                                                                                                                                                                                                                                                               |
| `target: es5`, `downlevelIteration`, `module` amd/umd/system/none, `baseUrl`, `outFile`, `alwaysStrict: false` removed                                       | none used                                                                                                                                                                                                                                                                                                                                                       |
| `noUncheckedSideEffectImports` defaults to true, `libReplacement` to false                                                                                   | no errors                                                                                                                                                                                                                                                                                                                                                       |
| still supported: `useDefineForClassFields: false`, `module: commonjs`, `resolveJsonModule`, `esModuleInterop`, `noUncheckedIndexedAccess`, `inlineSourceMap` | checked with `tsc --showConfig` and the output (below). The tsconfig is unchanged apart from `rootDir` in the tests config.                                                                                                                                                                                                                                     |
| Source maps: TS 7 maps no segment for the synthesized `exports.f = f;` lines, which TS 5 mapped to the `export function` line                                | The coverage report counts fewer statements and lines: lines 9,795 → 9,411, statements 16,023 → 15,639, branches and functions unchanged. These were always-covered module-load statements, so the percentages drop slightly (lines 91.17% → 90.88%). Same totals with vitest 4 and with vitest 5, so this comes from TS 7. Report figures only, not behaviour. |

Sources: the TypeScript 7.0 and 6.0 announcements (devblogs.microsoft.com/typescript), `tsc --help --all` of 7.0.2, and the typescript-eslint 8.75.0 package metadata.

### vitest 5

| change (vitest.dev/guide/migration, v5.0.0 release notes)                                                                          | effect here                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Node ≥ 22.12, Vite ≥ 6.4                                                                                                           | Node 24, and vite 8.4.2                                                                                                         |
| `vite` is a peer dependency, not a dependency                                                                                      | npm installs the peer, so it's in the lockfile as before and not added to package.json                                          |
| `clearMocks` defaults to true                                                                                                      | no test records mock calls in setup and reads them in a test; nothing changed                                                   |
| `vi.mock`/`vi.hoisted` inside a function or block throws                                                                           | all `vi.mock` calls are top-level                                                                                               |
| unawaited `resolves`/`rejects` fail the test                                                                                       | all are awaited                                                                                                                 |
| `toThrow("")`, `test.each` titles, `-t` joining with `>`, `test.sequential` removed, benchmark API rewritten, entry points removed | none used. `vitest/node`'s `parseAstAsync` (used by `tools/coverage-report`) is still exported.                                 |
| `VITEST_POOL_ID` is 1-based                                                                                                        | `tests/harness/start-bot.ts` only uses it to spread port blocks between workers: still distinct per worker                      |
| `json`/`junit`/`html` test reporters write under `.vitest/`                                                                        | not used. The coverage `json` reporter still writes `coverage/vitest/coverage-final.json`, which `tools/coverage-report` reads. |
| coverage `include`/`exclude` matching changed                                                                                      | not set                                                                                                                         |

## Checks

At each upgrade commit (`75ac37a` for TypeScript, `011056c` for vitest), on Node 24:

- `npm test` on SQLite: 122 files, 1,182 passed, 1 skipped.
- `npm test` on Postgres 16 (`TEST_PG_URL`, as CI): 121 files passed and 1 skipped, 1,183 tests passed and 1 skipped.
- `npm run lint` (eslint and the TS 7 type-check of the bot, tests, tools and demo), `npm run knip`, `npm run format:check` and `npm audit --audit-level=high` all pass.
- `npm run website:build` (docs:examples, docs:gen, the site build and the link check: 252 pages): `website/dist` is byte-identical to `main`'s.
- The registration dump (`tests/harness/dump-registration.cjs` on the built bot, as `registration-order.test.ts` runs it) is byte-identical to `main`'s.
- `built/`: every `.js` file is byte-identical to the TS 5.9 build of `main` once the `//# sourceMappingURL=` line is removed (209 files). Only the inline source maps differ, as described above.
- `npm run coverage` works with the TS 7 build on both vitest 4 and vitest 5. The figures differ from `main` only by the source-map change described above.
- `nix build .#default` passed at `75ac37a`, with the TS 7 binary running in the sandbox. At the head (`011056c`), `nix flake check --no-build` passes and `nix build .#default .#website` builds. The nix website output is byte-identical to `main`'s `website/dist`. The package uses `importNpmLock`, so there is no `npmDepsHash` to update. `website.nix` has no hash either.

`83ada51` changes only a noEmit type-check setting. With TS 5.9 I checked it against the type-check, eslint and prettier, but didn't run the test suite separately at that commit.

## Left

- Drop the `typescript` 5.9 package and the `typescript-7` alias once typescript-eslint supports a stable TypeScript 7 API (expected with 7.1). `@typescript/typescript6` also exists, a re-export of the 6.0 API, if moving eslint to 6.0 is ever wanted.
- CI workflows needed no change: they run the npm scripts.
