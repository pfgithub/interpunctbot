# Deploys from GitHub Actions, delayed data deletion, `games` retention

Session 4 of the parallel work after the Nix deploy (2026-12-10).

## A. Deploy from GitHub Actions

**Workflow** `.github/workflows/deploy.yml`:

- Triggers: `workflow_dispatch` (the branch picker, plus an optional `commit` input) and pushes
  to a `production` branch. Not on pushes to `main`.
- `resolve`: the commit must be on `main` or `production` (`merge-base --is-ancestor`).
- `test`: reuses `test.yml` (now also `workflow_call` with a `ref` input; its checkouts use
  `inputs.ref || github.sha`), so the full suite, SQLite and Postgres, runs on the deployed commit.
- `deploy`: environment `production` (the owner can require approval), `concurrency:
deploy-production` (never two at once, never canceled half-way), `git archive` of the commit
  with a virtual `.deploy-rev` file, sent over SSH with the `DEPLOY_SSH_KEY` environment secret
  and `StrictHostKeyChecking=yes` against `.github/deploy/known_hosts`. Log streamed into the
  job and its summary.

**Server side** `nix/deploy.nix` (`interpunct.deploy.*`) + `nix/deploy/interpunct-deploy.sh`:

- User `interpunct-deploy`; each key in `authorizedKeys` gets
  `command="/run/wrappers/bin/sudo …/interpunct-deploy receive",restrict`; sudo allows only
  that command. No shell, forwarding or pty. An assertion rejects option-prefixed or
  multi-line keys.
- `receive`: bounded upload (100 MiB), unpack into `/var/lib/interpunct-deploy/src/<time>/`
  (keeps 5), then starts the deploy as a transient unit `interpunct-deploy-run` (survives a
  dropped connection; the fixed name refuses a second deploy) and follows its journal.
- `run`: `nix build` of `.#<flakeAttr>` (fixed on the server: `networking.hostName`, i.e.
  `interpunct`), `nix-env --set` the system profile + `switch-to-configuration switch`, then
  the health check: `interpunct.service` active and every shard's heartbeat file
  (`/var/lib/interpunct/heartbeat/shard-N`, N from `heartbeat/shard-count`, else the unit's `INTERPUNCT_TOTAL_SHARDS`)
  written after the switch, within 300 s. Otherwise it switches back to the previous system
  and checks that one. Records `/var/lib/interpunct-deploy/current-rev` (on success) and a
  line per attempt in `.../history`. Prints `DEPLOY-RESULT: ok|rolled-back|…`.
- Host config: `interpunct.deploy.enable = true` with an **empty** `authorizedKeys`
  (placeholder): nothing can deploy until the owner adds the key.
- Database migrations are not rolled back (documented: deploys must stay backward-compatible).

**Monthly nixpkgs bump** `.github/workflows/flake-update.yml`: on the 3rd of each month (and
on demand), `nix flake update nixpkgs`, builds the package, both host configurations, runs
both VM tests, then pushes a branch `flake-update/<date>`. Never to main.

**Runbook** (`plans/deploy-runbook.md`): plan bullets updated; new section "Deploys from
GitHub Actions" (how it works, owner setup, revoking); "Bumping nixpkgs" points to the workflow.

## B. Delayed data deletion on guildDelete

`src/guildDeletion.ts`, wired in `index.ts` (bot side; transport-agnostic: `index.ts` passes
`inCache` and `isBotInGuild`, the latter `GET /guilds/{id}`, 50001/10004 = not a member).

- `guildDelete` (not `unavailable`): a row in the new `guild_deletions` table
  (`guild_id`, `delete_after` = now + 10 min) and a timer.
- When due: claim the row (compare-and-set on `delete_after`, so two shards or a newer
  removal don't double-process), check the cache and REST; still a member → drop the row;
  REST error (outage) → retry in an hour; else `deleteAllData()` and drop the row.
- `guildCreate` (joins after startup) deletes the row. Shard 0 at startup processes due rows,
  arms timers for future ones, and sweeps hourly.
- Privacy policy (`src/commands/help.ts`) now says "about 10 minutes later, once Discord
  confirms…". Game boards: "deleted after 90 days without use".
- Note for session 1 (transport swap): `@discordjs/core` emits GUILD_CREATE for every guild at
  startup; `cancelGuildDeletion` is a primary-key delete, cheap, but calling it only for
  joins after READY (as discord.js does) avoids thousands of startup queries.

## C. `games` retention

Migration `20261211100000_games_last_used`: `games.last_used` (bigint ms, backfilled to now,
indexed). Set on create, refreshed on every button press (`findGameData` touches the row
before reading it; missing row → "This game no longer exists.", as since Phase 2) and on
every state update. `src/retention.ts`: shard 0 purges games with `last_used` older than 90
days at startup and daily, in batches of 5000.

## Testing

- `npm test` (SQLite) and `TEST_PG_URL=… npm test` (Postgres 16 locally; CI uses 17): all
  green. `npm run lint` (eslint, 0 warnings, + typecheck), `npm run knip` clean.
- `tests/scenarios/data-deletion.test.ts` (timerScale 120, so 10 min = 5 s): deleted only after
  the delay and after a `GET /guilds/{id}`; other servers and personal panels untouched;
  rejoin cancels; a GUILD_DELETE that REST doesn't confirm deletes nothing; rows seeded
  before startup (due, and due 3 s later) are processed; an outage deletes nothing.
  The fake Discord gained `GET /guilds/:id` (403 50001 when the bot isn't a member, 404 10004
  when gone), `botRejoinsGuild`, `spuriousGuildDelete`.
- `tests/scenarios/games-retention.test.ts`: 91-day-old game purged at startup, 89-day-old
  kept; a purged game's button says it no longer exists; any press refreshes `last_used`;
  new games record it.
- `nix build .#checks.x86_64-linux.deploy` (new `nix/tests/deploy.nix`, TCG here, no KVM):
  a real SSH deploy with a test key through the forced command and sudo; switch; health
  check against the bot connected to a long-running fake Discord
  (`tests/harness/fake-discord-serve.ts`); `current-rev` and history; the key can't run other
  commands or forward ports; garbage input refused; a deploy whose bot can't reach Discord
  is rolled back automatically (back on the previous system, bot healthy, `current-rev`
  unchanged); a second deploy during one is refused. The build step is stubbed (the "source"
  names a prebuilt specialisation) since the VM has no network for a real `nix build`, and
  it uses `switch-to-configuration test` (no boot loader in test VMs).
- `nix build .#checks.x86_64-linux.host` (production config evaluates with the module).
- `actionlint` on all workflows: clean.
- Not tested: the workflows on GitHub itself (needs the secret, environment, host key), a real
  `nix build` of the flake on the server by the script (same command `nixos-rebuild` uses).

## Change in another session's area

- `nix/package.nix`: `npmDepsHash` updated for the `package-lock.json` change in `415554d`
  (edge process); the Nix package didn't build on main without it.

## Owner actions

1. Create the deploy key, put its public half in `interpunct.deploy.authorizedKeys`
   (`nix/hosts/interpunct/configuration.nix`).
2. Put the server's host key into `.github/deploy/known_hosts` (from the console:
   `cat /etc/ssh/ssh_host_ed25519_key.pub`; cross-check with `ssh-keyscan`).
3. Deploy once by hand (creates the `interpunct-deploy` user).
4. GitHub → Settings → Environments → `production`: required reviewer, deployment branches
   `main` + `production`, secret `DEPLOY_SSH_KEY`.
5. If repository Actions permissions are read-only, the nixpkgs workflow can't push its branch:
   allow read/write for workflows (Settings → Actions → General) or run it by hand.
   Steps in the runbook, "Deploys from GitHub Actions".
