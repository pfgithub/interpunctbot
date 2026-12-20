# Operations runbook

How to run inter·punct on a NixOS server built from this repository's flake: installing a
server, secrets, deploys, backups and restores, monitoring and the website.

Code, assets and configuration come from the flake. Secrets are created on the server, as
root-only files on its disk; they are never in the repository, encrypted or not. The data
is the Postgres database, which the nightly backups cover.

Names used below:

| name    | meaning                                                                    |
| ------- | -------------------------------------------------------------------------- |
| `HOST`  | the server's DNS name (`bot.interpunct.pfg.pw` in `nix/hosts/interpunct/`) |
| `$REPO` | your checkout of this repository, on the commit you deploy                 |

Everything runs from your own machine unless a step says `[HOST]` (run on the server as
root). Nothing here needs Nix on your machine: builds can run on the server.

What the tests cover (`nix flake check`): the package build, and the module in NixOS VM
tests (`nix/tests/`: Postgres, migrations, the bot against a fake Discord, the token in no
process's environment, heartbeat, backup + restore, the deploy path, monitoring). What only
a real server shows: the provider's hardware and network, real Discord, the real backup
storage. "Checks after a deploy" below covers those.

---

## 1. Accounts and things to prepare

1. **A Discord test application**, for trying changes against real Discord without the
   production token: developer portal → New Application → Bot. Enable the _Server Members_
   and _Message Content_ privileged intents (the bot uses both). Invite it to a test server
   with the same permissions as the real bot.
2. **Backup storage: bunny.net Storage** (any S3-compatible storage works the same way, with
   its own endpoint). Dashboard → Storage → Add Storage Zone:
    - name e.g. `interpunct-backups` (the zone is the S3 "bucket"; use it only for backups),
    - **enable S3** (it can only be turned on when the zone is created),
    - main region **away from the server**, so one site's outage can't take both. S3 is
      offered in de, uk, se, ny, la, sg, jh (check the list shown when creating the zone).
      Replication regions are optional.
    - From the zone's _FTP & API Access_ page note the zone name and the **password**
      (read-write, not the read-only one). With S3 these are the access key and secret.
    - Endpoint: `https://<region>-s3.storage.bunnycdn.com` (e.g. `se-s3.storage.bunnycdn.com`).

    bunny's S3 API was a _public preview_ when this was written (December 2026). "Checks
    after a deploy" tests it end to end (`restic check --read-data`); if it misbehaves, use
    the rclone fallback in "Backups".

3. **Uptime monitor**: a healthchecks.io-compatible check with period 1 minute, grace
   5 minutes, and an email/Discord-webhook integration. Copy its ping URL.
4. A **restic password**: `openssl rand -base64 32`. **Store it in your password manager.**
   It encrypts the backups: if the server is lost and this password with it, the backups
   can't be read. (The storage zone password and the Discord token don't need an off-server
   copy: they can be regenerated in bunny's dashboard / Discord's portal.)

## 2. Installing a server

The host config (`nix/hosts/interpunct/`) is for a Hetzner Cloud VM; another provider needs
its own `hardware-configuration.nix` and `networking.nix`. Size: the bot runs as the edge
plus `edge.botProcesses` bot processes, each holding several shards, so give it room; the
host config adds zram and a 4 GB swap file.

**With nixos-anywhere** (needs Nix on some machine; boots the target into a temporary
installer over SSH, partitions with `disk-config.nix` through disko, installs):

```
nix flake lock ./nix/install
nix run github:nix-community/nixos-anywhere -- --flake ./nix/install#interpunct --target-host root@HOST
```

The target can be any Linux the provider boots with your SSH key, e.g. its rescue system.

**From a rescue system without Nix locally:** boot the provider's rescue system, install
Nix there, partition with `disk-config.nix` (disko), `nixos-install --flake` and reboot.
`scripts/agent/` has the helper scripts a Claude Code cloud session uses for this (see
"Agent access").

**Other routes:** nixos-infect from a Debian image, or the NixOS ISO
(`nixos-generate-config`). Then copy the generated `hardware-configuration.nix` (and
`networking.nix` where the provider configures IPv6 statically) into
`nix/hosts/interpunct/`, keeping the boot loader settings.

The new system's SSH host key changes: remove the old line from `~/.ssh/known_hosts`, and
update `.github/deploy/known_hosts` (see "Deploys from GitHub Actions").

## 3. Host configuration

In `nix/hosts/interpunct/configuration.nix`, for a new host (`PLACEHOLDER` marks what is
still unset):

- `services.interpunct.owners`: the bot owners' Discord user ids. `syncSlashCommands`: optional (development bots only; not a secret).
- `users.users.root.openssh.authorizedKeys.keys`: your SSH public key(s). **Without this
  you lock yourself out**, because password login is off.
- `services.interpunct.backup.repository`: `s3:https://<region>-s3.storage.bunnycdn.com/<zone name>/interpunct-db`.
- `system.autoUpgrade`: left off (not set); see "Updates".
- Outside it, `src/bot/features/help/pages.ts`: `HOSTING` is the provider and region quoted in the privacy policy;
  change it if the server moves.

No secrets go in here (see the next step). Check that it evaluates:

```
nix flake check --no-build
```

## 4. Secrets (on the server)

Secrets live only on the server, as plain files readable by root alone, in
`/var/lib/interpunct-secrets` (directory `0700`, files `0400`). systemd hands each service
only the ones it needs (`LoadCredential`); the bot itself never runs as root and can't read
the directory. Nothing secret is in the repository, in the Nix store or in an environment
variable.

| file                      | content                                                                           | used by                      | if missing                              |
| ------------------------- | --------------------------------------------------------------------------------- | ---------------------------- | --------------------------------------- |
| `token`                   | the Discord bot token, only the token                                             | the edge (`interpunct-edge`) | the edge, and so the bot, doesn't start |
| `listing/top.gg`          | top.gg API token                                                                  | server-count posts           | no top.gg posts                         |
| `listing/discord.bots.gg` | discord.bots.gg API token                                                         | server-count posts           | no discord.bots.gg posts                |
| `heartbeat-url`           | the uptime monitor's ping URL                                                     | uptime ping (every minute)   | no ping (the timer skips)               |
| `restic-password`         | the restic password                                                               | nightly backup               | no backups (the timer skips)            |
| `restic-s3-env`           | `AWS_ACCESS_KEY_ID=<zone name>` and `AWS_SECRET_ACCESS_KEY=<zone password>` lines | nightly backup               | no backups                              |

The monitoring secrets are in "Monitoring" below.

Run on the server (`ssh root@HOST`, bash), **one line at a time** (pasting several lines
at once makes `read` swallow the next pasted line as the value). `read -rs` keeps the
values out of the shell history, the screen and `ps`. The paths are absolute, so the
current directory doesn't matter.

```
install -d -m700 -o root -g root /var/lib/interpunct-secrets /var/lib/interpunct-secrets/listing
S=/var/lib/interpunct-secrets

read -rsp 'Discord token: ' v; echo; printf '%s' "$v" | install -m400 /dev/stdin $S/token; unset v
read -rsp 'Ping URL: ' v; echo; printf '%s' "$v" | install -m400 /dev/stdin $S/heartbeat-url; unset v
read -rsp 'restic password: ' v; echo; printf '%s' "$v" | install -m400 /dev/stdin $S/restic-password; unset v
read -rsp 'storage zone password (read-write): ' v; echo; printf 'AWS_ACCESS_KEY_ID=%s\nAWS_SECRET_ACCESS_KEY=%s\n' <zone name> "$v" | install -m400 /dev/stdin $S/restic-s3-env; unset v

ls -la $S $S/listing   # all -r-------- root root
# lengths only, no values: none may be 0
for f in token heartbeat-url restic-password; do echo "$f: $(wc -c < $S/$f)"; done
awk -F= '{print $1": "length(substr($0, index($0, "=") + 1))}' $S/restic-s3-env
```

To change a secret later, run the same line again (`install` replaces the file), then
restart the service that uses it (`systemctl restart interpunct-edge` for the token,
`interpunct` for the listing tokens; the timers pick up the others on their next run).

The module refuses a secret path in the Nix store (it's world-readable); keep these files
where they are.

**Token rotation:** reset it in the Discord developer portal (Bot → Reset Token), replace
`token` as above, `systemctl restart interpunct-edge`. Do it whenever anything looks off.

## 5. Deploying

**From GitHub Actions** (the normal way; setup and details in "Deploys from GitHub Actions"
below): Actions → Deploy → Run workflow. It runs the tests, builds on the server, switches,
checks health and rolls back automatically.

**By hand**, from a checkout on any machine. Dump the database first, so a rollback can
undo the deploy's migrations (`[HOST]`, root):
`(umask 077; sudo -u postgres pg_dump -Fc interpunct > /root/before-deploy.dump)`. Then:

```
git archive HEAD | ssh root@HOST 'rm -rf /root/src && mkdir /root/src && tar -x -C /root/src'
ssh root@HOST nixos-rebuild switch --flake path:/root/src#interpunct
```

or, with Nix locally:
`nix run nixpkgs#nixos-rebuild -- switch --flake .#interpunct --target-host root@HOST --build-host root@HOST`.
Then `[HOST]`:

```
systemctl status interpunct postgresql | head -30
journalctl -u interpunct-edge -u interpunct -f   # migrations, the edge's shards, then "bot: ready"
```

Tag what you deployed by hand (`git tag deployed-YYYY-MM-DD`; push it) so the next deploy
knows what's running. Roll back a bad manual deploy with `[HOST] nixos-rebuild switch
--rollback` (or an older generation in the boot menu); that doesn't undo migrations: if the
deploy ran any, first restore `/root/before-deploy.dump` ("Replacing the bot's database" in
"7. Restoring").

Only one instance may hold a bot token at a time, or every command is answered twice: when
moving to another server, stop the bot on the old one before starting it on the new one.

## 6. Checks after a deploy

After changes that tests can't fully cover (a new server, a NixOS or dependency upgrade, a
transport change), with the test application or in production:

- Work through `plans/manual-test-checklist.md` (what only real Discord can show: pings,
  permissions, restarts with cold caches, uploads, third-party APIs, latency).
- `journalctl -u interpunct` shows every shard ready; `ls /var/lib/private/interpunct/heartbeat`
  has one file per shard; the uptime check is green within a few minutes.
- Backups, end to end (after setting up a new storage zone, do all of it):
    ```
    systemctl start restic-backups-interpunct-db; journalctl -u restic-backups-interpunct-db -n 30
    restic-interpunct-db snapshots                # a snapshot tagged pg_dump
    restic-interpunct-db check --read-data        # downloads and verifies every pack
    systemctl start restic-backups-interpunct-db  # a second run: also exercises `forget --prune`
    restic-interpunct-db check
    ```
    If any of these fail with an S3 error (e.g. `NotImplemented`, signature or ETag errors),
    try `services.restic.backups.interpunct-db.extraOptions = [ "s3.bucket-lookup=path" ];` /
    `AWS_DEFAULT_REGION=<region>` in `restic-s3-env`, else switch to the rclone fallback.
- A restore test (also monthly): "Restoring" below, into a scratch database.
- Memory: `systemctl status interpunct` (the "Memory:" line) after an hour.
- Recent error reports:
  `sudo -u postgres psql interpunct -c "select source, message, count, last_seen from error_reports order by last_seen desc limit 20"`.

## 7. Restoring

**A restore test**, into a scratch database (the bot keeps running):

```
restic-interpunct-db dump latest interpunct.dump > /root/restore-test.dump
sudo -u postgres createdb restoretest
sudo -u postgres pg_restore -d restoretest --no-owner --exit-on-error < /root/restore-test.dump
sudo -u postgres psql restoretest -c "select count(*) from guilds"
sudo -u postgres dropdb restoretest; rm /root/restore-test.dump
```

**Replacing the bot's database** with a dump (a backup, or a `pg_dump -Fc` from elsewhere):

```
restic-interpunct-db dump latest interpunct.dump > /root/interpunct.dump   # or copy a dump there
systemctl stop interpunct
sudo -u postgres dropdb --if-exists interpunct
sudo -u postgres createdb -O interpunct interpunct
install -d -m700 -o postgres /run/interpunct-restore     # /root isn't readable by postgres
install -m600 -o postgres /root/interpunct.dump /run/interpunct-restore/
sudo -u postgres pg_restore -d interpunct --no-owner --no-privileges --role=interpunct \
  --exit-on-error /run/interpunct-restore/interpunct.dump
rm -r /run/interpunct-restore
systemctl start interpunct; journalctl -u interpunct -n 50
```

`--role=interpunct` makes every restored table and sequence owned by the bot's role, which
connects with peer auth (no password). The dump includes `knex_migrations`, so at start the
bot runs only migrations newer than the dump. Pending timed events are in the dump too.
Check: `sudo -u postgres psql interpunct -c "select tableowner, count(*) from pg_tables where schemaname='public' group by 1"`
(only `interpunct`).

**Losing the server:** everything comes back from the repository except the data, which
comes from the backups, which need the restic password from your password manager. The
storage zone password can be reset in bunny's dashboard, the Discord token in Discord's.
A full restore onto a fresh server is steps 2–5, then "Replacing the bot's database".

## Agent access (optional)

`nix/agent-access.nix` (`interpunct.agentAccess`) lets a Claude Code cloud session SSH into
the server to deploy and debug. Those sessions can only make outbound HTTPS connections, so
SSH is carried inside a WebSocket: Caddy serves `https://HOST` with a Let's Encrypt
certificate and passes `/ssh-tunnel/` to websockify, which only forwards to the machine's
own sshd. Logins still need the session's SSH key, listed in `authorizedKeys`.

- A new session makes a new key (the old one is lost with its container); it asks you to
  put its public key in `nix/agent-access.json` (`sessionKey`, which the host's
  `authorizedKeys` reads) and in `scripts/agent/rescue-access.sh` (a unit test checks the two
  match), and you give
  it the server's host key (`cat /etc/ssh/ssh_host_ed25519_key.pub`), which pins the server.
- The session connects with `scripts/agent/ssh.sh` and deploys the working tree with
  `scripts/agent/deploy-test-vm.sh HOST interpunct` (builds on the server, then checks the
  tunnel and starts a temporary websockify if the new config broke it). HOST is required, and
  the script refuses the production host: production is deployed by the Deploy workflow.
- For an install, `scripts/agent/rescue-access.sh HOST` (run as root in the provider's
  rescue system) gives the session the same tunnel before NixOS exists.
- Root on the server can read the bot token, so the session can too. Keep access on only
  while it's needed: `enable = false` and deploy removes it, key included.

---

## Website (interpunct.info on GitHub Pages)

The site is `website/` (Astro, in the old site's Discord-like outline). Its command and docs
pages are generated from the bot's code **at build time** and never committed;
`.github/workflows/pages.yml` builds it and deploys it to GitHub Pages. It deploys together
with the bot, so the site never describes commands the running bot doesn't have yet: the
Deploy workflow runs it with the commit it just deployed, after the bot's deploy succeeded.
After a deploy by hand, run it yourself with the commit on the server (Actions → Deploy
interpunct.info → Run workflow → `ref`). Pushes to `main` only build and link-check the site
(the Test workflow). It replaces the Netlify site.

```
npm run website:build   # the whole build → website/dist:
                        #   docs:record    record help's panels and examples on the bot (test harness)
                        #   docs:gen       generate the pages from the bot's code
                        #   then npm ci, astro build + Pagefind, link checker
npm run build && npm run docs:gen   # after changing a command or docs page
```

CI (`test.yml`, job `docs`) runs the same build and fails if an example errors, a slash
description contains a docs helper call (`{`), or any link on the site, any redirect, or any
interpunct.info URL / docs path in the bot's source points nowhere.
`node website/scripts/check-links.mjs website/dist --external` also requests every external
link (not in CI: slow and flaky).

**One-time setup (owner, in GitHub and DNS; nothing here can do it):**

1. GitHub Pages for this repository. For a private repository owned by a user account,
   Pages needs a paid plan (GitHub Pro); the published site is public either way.
2. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
3. Settings → Environments → **github-pages** → Deployment branches and tags: allow the
   branches the bot is deployed from (`production`, and `main` if you start Deploy from
   `main`), or choose "No restriction". The Pages deploy runs on the branch the Deploy
   workflow ran on. Then deploy (or run the Pages workflow by hand with the deployed commit)
   and check the `*.github.io` URL the deploy job prints.
4. Settings → Pages → Custom domain: `interpunct.info` (the build also ships `CNAME`).
   Optionally verify the domain for the account (Settings → Pages → Verified domains) so nobody
   else can claim it.
5. DNS, at the domain's DNS provider, replacing the Netlify records:
    - apex `interpunct.info`: `A` 185.199.108.153, 185.199.109.153, 185.199.110.153,
      185.199.111.153 and `AAAA` 2606:50c0:8000::153, 2606:50c0:8001::153, 2606:50c0:8002::153,
      2606:50c0:8003::153 (remove Netlify's `A`/`ALIAS`/`ANAME` record)
    - `www`: `CNAME pfgithub.github.io.`
    - if the domain's nameservers are Netlify DNS, recreate the zone at the registrar or
      another DNS host first (keep any MX/TXT records, e.g. for email).
6. Once the certificate is issued (can take up to an hour after DNS): Settings → Pages →
   **Enforce HTTPS**.
7. Check: `https://interpunct.info/support/`, `/invite/`, `/privacy/`, `/tos/`,
   `/.well-known/security.txt`, `/help/ticket/setup/`. Then delete the Netlify site.

Redirects (short URLs and old pages' URLs) are `website/redirects.json`: Astro generates a
redirect page for each, and the `/path/*` rules (`/support/*`, `/invite/*`) are followed by
the 404 page's script (`website/src/pages/404.astro`), since GitHub Pages serves 404.html for
any path it doesn't have.

---

## Operating the server

**Logs:** `journalctl -u interpunct` (bot), `-u postgresql`, `-u restic-backups-interpunct-db`,
`-u interpunct-heartbeat`, `-u interpunct-edge`. Journald keeps up to 2 GB / 1 month.

**Restart:** `systemctl restart interpunct` restarts the bot processes (the edge keeps the
gateway sessions; they resume). `systemctl restart interpunct-edge` reconnects the gateway
too. A crashed bot process is restarted by the launcher after 5 s; a crashed launcher or
edge is restarted by systemd, forever. There is no other layout to switch to: to roll back
the edge, deploy an earlier commit (or `nixos-rebuild switch --rollback`).

**Deploys from GitHub Actions** (`.github/workflows/deploy.yml`, server side `nix/deploy.nix`):

_How it works._ Actions → Deploy → Run workflow: pick the branch (and optionally a commit on
it); pushes to a `production` branch deploy too. Never pushes to `main`. The commit must be on
`main` or `production`. The test suite (`test.yml`: SQLite and Postgres, the flake, and the NixOS
VM tests of the module, monitoring and this deploy script) runs on it first, then
the `deploy` job in the GitHub environment `production`. It sends `git archive` of the commit
over SSH as the user `interpunct-deploy`, whose key can only run the deploy script (forced
command, `restrict`: no shell, no forwarding; sudo allows only that script). The script, in a
systemd unit of its own (`interpunct-deploy-run`, so a dropped connection doesn't stop it and
two deploys can't overlap):

1. unpacks the source to `/var/lib/interpunct-deploy/src/<time>/` (the newest 5 are kept),
2. builds `.#interpunct` from it (`nix build`; the flake attribute is fixed on the server),
3. dumps the database to `/var/lib/interpunct-deploy/db-before-deploy.dump` (root only;
   replaced by the next deploy) and notes the migrations it has run; if the dump fails, the
   deploy stops there,
4. makes it the new system generation and switches to it,
5. waits up to 5 minutes for `interpunct.service` and `interpunct-edge.service` to be active and every shard's heartbeat to
   be written after the switch (each shard writes it when its gateway is ready),
6. on failure switches back to the previous system and checks that one is healthy again. If
   the new system ran migrations, the database is first restored from the dump (what was
   written since the switch is lost); otherwise it is left as it is.

The log streams into the job and its summary. The deployed commit is in
`/var/lib/interpunct-deploy/current-rev`; every attempt is a line in `.../history`
(time, commit, system, `ok` / `rolled-back` / `rolled-back-unhealthy` / `build-failed` / `dump-failed`). On the
server: `journalctl -u interpunct-deploy-run`.

_A rollback after migrations restores the dump._ Migrations may change the database in ways
the previous code can't read (renamed or dropped columns, converted settings, the baseline
replacing the squashed migrations' records), so an automatic rollback puts back the dump taken
before the switch whenever the new system ran migrations. A rollback by hand doesn't: restore
`/var/lib/interpunct-deploy/db-before-deploy.dump` yourself ("Replacing the bot's database"
in "7. Restoring", with this file in place of the restic dump) before switching back.

_The key is root in effect:_ it deploys whatever source it's given, and a NixOS configuration
can do anything. So it lives only in the `production` environment, which should require your
approval.

_One-time setup (owner):_

1. **Deploy key:** on your machine, `ssh-keygen -t ed25519 -N '' -C github-actions-deploy -f interpunct-deploy`.
   Put the public half (`interpunct-deploy.pub`, one line) into `interpunct.deploy.authorizedKeys`
   in `nix/hosts/interpunct/configuration.nix`.
2. **Host key:** from the server's console (Hetzner Cloud → server → Console) or an SSH
   session you already trust: `cat /etc/ssh/ssh_host_ed25519_key.pub`. Add the line
   `bot.interpunct.pfg.pw ssh-ed25519 AAAA…` to `.github/deploy/known_hosts`. (Optionally
   compare with `ssh-keyscan -t ed25519 bot.interpunct.pfg.pw`; it must be identical. Don't
   take the scan alone: it could be anyone answering.)
3. Commit both and deploy **by hand once** ("Deploying"), so the server has the
   `interpunct-deploy` user and your key.
4. **GitHub:** Settings → Environments → New environment `production`:
    - Required reviewers: yourself (every deploy then waits for your click).
    - Deployment branches and tags: selected, `main` and `production`.
    - Environment secret `DEPLOY_SSH_KEY`: the whole private key file (`interpunct-deploy`).
      Then delete the private key from your machine (a new one is easy to make).
5. Actions → Deploy → Run workflow on `main`. Check the summary says "Deployed".

To revoke: remove the key from `authorizedKeys` and deploy, and delete the secret. To turn
deploys off: `interpunct.deploy.enable = false`.

**Updates:** nightly auto-upgrades are off in the host config: deploys are pushed from
GitHub Actions or by hand ("Deploying"). When on, `system.autoUpgrade` rebuilds every night at ~04:40 UTC from the branch in
`system.autoUpgrade.flake` with the latest `nixos-26.11` channel (security fixes), and
reboots between 04:00 and 06:00 only if the kernel changed. Anything merged into that
branch is deployed by the next night, so only merge reviewed changes there (a dedicated
`production` branch is suggested); the server must be able to fetch it. To roll back a bad
deploy: `[HOST] nixos-rebuild switch --rollback` (or pick an older generation in the boot
menu).

**Bumping nixpkgs in the repo:** monthly, the "Update nixpkgs" workflow
(`.github/workflows/flake-update.yml`; also Actions → Update nixpkgs → Run workflow) runs
`nix flake update nixpkgs`, builds the package and the host configuration, runs the VM
tests and pushes the new `flake.lock` to a branch `flake-update/<date>` (never to main).
Review the diff, merge it into main, deploy. By hand: `nix flake update nixpkgs`, then
`nix build .#interpunct` and `nix flake check` before merging. A `package-lock.json` change
needs nothing in `nix/package.nix`: it reads the lockfile itself (`importNpmLock`).

**Postgres major upgrades** are deliberate: `services.postgresql.package` is pinned to 17.
To move to a newer major: dump (`pg_dump -Fc`), switch the package, restore as in
"Restoring".

**Backups:** nightly at ~03:17 UTC, `pg_dump` streamed into restic
(encrypted, deduplicated) in the bunny storage zone; daily snapshots are kept for 60 days
(`backup.pruneOpts`). Check: `restic-interpunct-db snapshots`. The timer silently skips
while `/var/lib/interpunct-secrets/restic-password` (or `restic-s3-env`) is missing, so check
`systemctl list-timers restic-backups-interpunct-db` and the latest snapshot's date after
any change to the secrets.

_rclone fallback_ (if bunny's S3 API misbehaves with restic): restic's `rclone:` backend
with an rclone `s3` remote pointed at the same bunny endpoint. Put this in
`/var/lib/interpunct-secrets/rclone.conf` (`install -m400` as in "Secrets"):

```
[bunny]
type = s3
provider = Other
endpoint = https://se-s3.storage.bunnycdn.com
access_key_id = <zone name>
secret_access_key = <zone password>
force_path_style = true
```

and in `configuration.nix`:

```
backup.repository = "rclone:bunny:<zone name>/interpunct-db";
backup.rcloneConfigFile = "/var/lib/interpunct-secrets/rclone.conf";
backup.environmentFile = null;
```

bunny's FTP (plain text, and rclone has known problems with bunny's FTP server) and its
HTTP Storage API (no restic/rclone backend) are not good options. Another S3 provider is
the other way out: only `repository` and `restic-s3-env` change.

**Uptime ping:** the uptime check alerts when the minutely ping stops
(server down, bot down, any shard not connected for 2 minutes, or the network down) and when
it reports `/fail` (a stale shard, with the reason in the check's log). It stays the
outside check: the monitoring below runs on the same box and can't report the box itself
being down.

### Removed-server reconciliation

After READY on all its shards, each bot process compares the servers it has stored with the servers Discord says the bot is in, and schedules data deletion (10 minutes later, with a REST check that the bot really left, cancelled if it rejoins) for the ones missing. This catches servers that removed the bot while it was down. The first run after this shipped can schedule years of backlog at once; later runs find almost nothing.

**Before the first deploy with it:** deploy once with `reconcileRemovedGuilds = "dry-run"`, check the count in the summary lines, then switch to `"on"`. To stop a run in progress, set `"off"` and restart. Already scheduled rows stay in `guild_deletions`; `delete from guild_deletions` drops them all, including genuine pending removals. The deletion can't be undone (backups expire within 60 days).

**How many.** Roughly: the rows in `guilds` (the only table it reads), minus the servers the bot is in now. In metrics, that is about `interpunct_db_rows{table="guilds"}` minus `sum(interpunct_edge_guilds)` (per shard). For a closer number before deploying, run this against production. It counts the stored server ids without a pending deletion; subtract the servers the bot is in (a dry run, below, gives the exact number):

```sql
select count(*) from guilds
where id ~ '^[1-9][0-9]{15,19}$' and id not in (select guild_id from guild_deletions);
-- minus the servers the bot is in (≈ sum(interpunct_edge_guilds))
```

**How fast.**

1. **Finding them: a minute or two.** Each process reads the stored ids 500 per query and pauses 1 s between queries. Inserts go into `guild_deletions` in the same batches. At 50,000 rows, that is about 100 queries and 100 s per process.
2. **Deleting them: one server a second.** Each row is due 10 minutes after it was scheduled. A run that schedules more than 100 servers sets no timers. Process 0's hourly sweep picks the rows up instead, so deletions start about an hour after the deploy. Each server costs one REST `GET /guilds/:id`, which returns a 403 for a server the bot left, plus one delete transaction. That is 3,600 servers an hour; 20,000 servers take about 5½ hours.

    The pace is set by Discord's invalid-request limit: 10,000 failed requests (401/403/429) in 10 minutes gets the IP banned for an hour. One check a second uses 600 of those 10,000. While a sweep is still running, the next hourly one is skipped.

3. **Later runs: almost nothing.** Normally a few servers removed during a deploy. A run that schedules 100 servers or fewer sets their timers, so they are checked 10 minutes later, as a GUILD_DELETE is.

**What you'd see.**

- **Logs:** one line per server, `guilds: not in READY, data deletion scheduled guild=<id>`. Then one line per process, `guilds: reconciled with READY shards=<n> mode=on scheduled=<N> ms=<t>`. From the sweep, one `guilds: data deleted guild=<id>` a second.
- **Metrics:** `interpunct_guild_reconciled_total{result="scheduled"}` jumps by N. `interpunct_guild_deletions_pending` jumps by N, then falls by about 3,600 an hour. `interpunct_guild_data_deletions_total{result="deleted"}` and `interpunct_retention_deleted_total{data="guild_data"}` rise at the same pace. `interpunct_db_rows{table="guilds"}` falls. The REST metrics show a steady 403 on `GET /guilds/:guild_id`.
- **Warning sign:** `result="still_member"` should stay near 0. A rising count means the reconciliation scheduled servers the bot is in (the REST check then keeps their data).
- **If a check fails:** a Discord outage counts `result="retry"` and is tried again an hour later. Nothing is deleted.

**The switch.** Config `reconcileRemovedGuilds` (NixOS: `services.interpunct.reconcileRemovedGuilds`):

- `"on"`: the default.
- `"dry-run"`: logs `guilds: not in READY, data deletion not scheduled (dry run) guild=<id>` and counts `result="dry_run"`, but writes nothing.
- `"off"`.
- Any other value means `"dry-run"`, with a warning.

### Monitoring (Prometheus, Grafana, alerts)

`nix/monitoring.nix`, on in `nix/hosts/interpunct/configuration.nix`
(`interpunct.monitoring`). What runs, all on 127.0.0.1 only:

| service                        | port           | what                                                                                                     |
| ------------------------------ | -------------- | -------------------------------------------------------------------------------------------------------- |
| the bot processes              | 9400 + process | `/metrics` per bot process (`src/observability/bot-metrics.ts`)                                          |
| `interpunct-edge`              | 9399           | `/metrics` of the edge: shards' gateway state, proxied and refused requests (`src/edge/edge-metrics.ts`) |
| `prometheus`                   | 9090           | scrapes every 30 s, keeps 30 days (max 2 GB), evaluates `nix/monitoring/alerts.yml` and `recording.yml`  |
| `prometheus-longterm`          | 9091           | copies only the `interpunct:*` aggregates from 9090 every 5 min, keeps them 2 years (max 1 GB)           |
| `prometheus-node-exporter`     | 9100           | host CPU, memory, disk, network, systemd unit states, and the textfile metrics below                     |
| `prometheus-postgres-exporter` | 9187           | Postgres (as the `postgres` user over the socket)                                                        |
| `alertmanager`                 | 9093           | sends alerts to Discord (only runs with the webhook secret)                                              |
| `grafana`                      | 3000           | dashboards, behind Caddy                                                                                 |

**RAM:** about 0.5 GB for all of it (Prometheus 150–300 MB, Grafana 100–150 MB, the
long-term Prometheus ~50 MB, the rest 20–40 MB each), with `MemoryMax` caps (Prometheus
768 MB, Grafana 384 MB, the long-term Prometheus 256 MB, the others 128 MB) so it can't take
memory from the bot. Disk: well under 1 GB for 30 days, plus a few hundred MB for two years
of aggregates in `/var/lib/private/prometheus-longterm`.

**Dashboards:** "inter·punct" (health: shards, gateway, commands, REST, processes, timed
events, host) and "inter·punct usage" (product and growth: guilds, joins and removals,
active guilds, feature usage and configured features, interaction and REST latency, deploys,
the gateway identify budget, backups, database sizes, error fingerprints, the edge). Panels
marked "(1 year)" read the long-term Prometheus; the rest read the main one. Every graph
shows deploys as annotations (`interpunct_build_info`, from the deploy's `current-rev`).

Where the usage numbers come from: the edge measures what it relays (guilds per shard,
joins/removals, interaction response times and Discord's REST latency per route, the identify
budget from `GET /gateway/bot`); the first bot process reads the database every 15 minutes
(`src/observability/db-stats.ts`: today's `usage_daily` totals, guilds per configured feature, rows per table,
error fingerprints) and also writes those numbers to the `stats_daily` table, so they are in
the database backups too. Labels are code-defined names only: no ids, no content. What people
type as unknown commands is not recorded, only how many.

**Textfile metrics** (node_exporter reads `/var/lib/interpunct-metrics/*.prom`):
`build-info.prom` (the deployed commit, rewritten when `/var/lib/interpunct-deploy/current-rev`
changes), `backup.prom` and `heartbeat.prom` (the time of the last successful backup and
heartbeat, written after each successful run; 0 until the first one, so a backup that never
ran alerts). On the first deploy with monitoring, `BackupStale` fires even when backups are
set up, until the first nightly run; `systemctl start restic-backups-interpunct-db` once
clears it.

**History before this:** the long-term Prometheus starts empty on its first deploy. Older
usage is in `usage_daily` (400 days; `plans/usage-queries.md`); nothing needs to be done for
it. Nothing to back up either: everything in it can be recomputed from the main Prometheus
for the last 30 days and is otherwise in `stats_daily`/`usage_daily`.

**Secrets** (in `/var/lib/interpunct-secrets`, as in "Secrets"):

| file                                           | contents                                                           | without it                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `grafana-gate.env`                             | `INTERPUNCT_GRAFANA_KEY=<key>` (32+ characters)                    | Grafana's URL answers 404 to everyone                                     |
| `alert-discord-webhook`                        | a Discord webhook URL (channel settings → Integrations → Webhooks) | no alert delivery (Alertmanager is skipped); alerts still show in Grafana |
| `grafana-admin-password`, `grafana-secret-key` | generated on the first start                                       | (created automatically)                                                   |

```
[HOST]
S=/var/lib/interpunct-secrets
printf 'INTERPUNCT_GRAFANA_KEY=%s\n' "$(openssl rand -hex 32)" | install -m400 /dev/stdin $S/grafana-gate.env
systemctl restart caddy        # Caddy reads the key at start
read -rsp 'Discord webhook URL: ' v; echo; printf '%s' "$v" | install -m400 /dev/stdin $S/alert-discord-webhook; unset v
systemctl start alertmanager
cut -d= -f2 $S/grafana-gate.env        # the key, for the URL below
cat $S/grafana-admin-password          # Grafana's admin password (only for editing)
```

**Opening Grafana:** visit `https://bot.interpunct.pfg.pw/grafana/?key=<key>` once per
browser. Caddy checks the key, sets a cookie (a year, HttpOnly, Secure, only for `/grafana`)
and redirects to `/grafana/`; that request isn't written to Caddy's access log. Without the
cookie or the key every `/grafana` request gets 404 from Caddy and never reaches Grafana.
The dashboards then open without a login: anyone through the gate is an anonymous
**Viewer** (read-only; no Explore, no edits, no snapshots or public dashboards, no plugin
installs). Treat all of Prometheus' data as readable by whoever has the key, since a Viewer
can send any query to the datasource. The admin login at `/grafana/login` (user `admin`,
the generated password) is only needed to edit dashboards; sign-up and API basic auth are
off. The dashboards ("inter·punct", "inter·punct usage") are provisioned from their
description in `nix/monitoring/dashboards.mts` and read-only in the UI: change the panels
there and deploy (a panel built in Grafana goes in as its title, size, unit and queries).
No DNS change is needed: Grafana shares the `bot.interpunct.pfg.pw` site with the agent
tunnel (Caddy keeps serving it after `interpunct.agentAccess` is turned off).

**Isolation:** Grafana runs as its own `grafana` user with `ProtectSystem=strict`; the
secrets directory, the bot's state, `/var/lib/private` and the Postgres socket directory are
invisible to it; it has no Postgres role and no Postgres datasource (the long-term charts
come from the second Prometheus, not the database); it may reach only loopback
(`IPAddressAllow`), and a firewall rule lets the `grafana` user open new connections only to
the two Prometheus instances (127.0.0.1:9090 and :9091), not to the bot's or the edge's
metrics ports or the exporters.
Prometheus runs without its admin and lifecycle APIs, and with a 20 s timeout, 5M samples
and 4 concurrent queries per query, so a viewer can't exhaust its memory. The postgres
exporter uses its own role `postgres-exporter` with only `pg_monitor` (read-only, 3
connections, 10 s statements). Caddy caps request bodies at 1 MB and holds at most 32
connections to Grafana. There is no per-client rate limit: stock Caddy has none, and the
rate-limit module is a third-party plugin (a custom Caddy build) not worth adding for a
key-gated page.

**Rotating the key** (e.g. a browser was lost): write a new `grafana-gate.env` as above and
`systemctl restart caddy`; every old cookie stops working. The admin password is changed
in Grafana (Profile → Change password); the file only seeds the first start.

**Alerts** (`nix/monitoring/alerts.yml`, tested by `nix/monitoring/alerts.test.yml`):
shard down or its gateway not ready, reconnect loops, command error rate over 5%, error
reports over 10/min, REST 429s, invalid requests near Discord's 10,000/10 min ban,
event-loop lag, bot process memory, overdue timed events, host memory/swap/disk, failed systemd
units (bot, Postgres, backup, Caddy, the monitoring services), Postgres down, an exporter
down; the edge down, and anything its proxy refused (a route, a mention, a message body, a
rate cap or a bot process's gateway message); the gateway identify
budget below 25% (warning) or 5% (critical: a restart loop can lock the bot out for up to a
day); no successful backup for 26 h; no heartbeat sent for 1 h. The backup alert also fires
while backups aren't set up yet (no `restic-password`): that is on purpose. A critical
alert silences the warning about the same trouble: a shard whose gateway is down isn't also
reported for reconnecting, and a used-up identify budget isn't also reported as low. Alerts repeat every 6 h while firing and
post again when resolved. Check: `systemctl status alertmanager`; a test alert:
`curl -XPOST -H 'Content-Type: application/json' localhost:9093/api/v2/alerts -d '[{"labels":{"alertname":"Test"}}]'`.

**Without Grafana:** `curl -s localhost:9400/metrics` (bot process 0), `localhost:9399/metrics` (the edge), `curl -s
'localhost:9090/api/v1/alerts'`, or an SSH tunnel to Prometheus' own UI:
`ssh -L 9090:127.0.0.1:9090 root@bot.interpunct.pfg.pw`.

**Logs:** the bot logs one line per event to the journal with a syslog priority:
`journalctl -u interpunct -p warning` shows only warnings and errors (error: something is broken and needs a look; warning: a failure the bot handled, worth a look when it repeats). A line reads `area: event field=value…` (`guilds: left, data deletion scheduled guild=123`), and carries `process=N` (the bot process index, or `launcher`); `journalctl -u interpunct -g 'guild=123'` finds one server's lines. `journalctl -u interpunct-edge` has the gateway and proxy refusals (`edge proxy: refused …`). Lines hold ids, command names and error messages, never message content. `src/observability/log.ts` has the conventions.

## Reference: what the module runs

- `interpunct.service`: `DynamicUser` `interpunct`, state in `/var/lib/interpunct` (→
  `/var/lib/private/interpunct`: `heartbeat/`, `.restarting*`), settings in a
  generated JSON file in the store (no secrets), listing tokens via `LoadCredential`, no
  Discord token, Postgres via `/run/postgresql` with peer auth. `ExecStartPre` runs the
  migrations; `ExecStart` runs the launcher (`src/launcher.ts`), which forks
  `edge.botProcesses` bot processes, with `--permission` (fs limited to the app, settings,
  credentials and state dir), `--disable-proto=delete`,
  `--disallow-code-generation-from-strings`, and the systemd sandbox
  (`ProtectSystem=strict`, `NoNewPrivileges`, empty `CapabilityBoundingSet`,
  `SystemCallFilter=@system-service ~@privileged ~@resources`, …). It reaches Discord only
  through the edge's sockets (group `interpunct-edge-clients`).
- `interpunct-edge.service` (`src/edge/`): its own `DynamicUser`, the only process with the
  Discord token (`LoadCredential`). It runs every gateway shard (the count from
  `/gateway/bot` unless `edge.totalShards` is set) and the REST proxy with its policy (route
  allowlist, mention rules and cap, rate caps), on the unix sockets of
  `interpunct-edge-gateway.socket` / `interpunct-edge-rest.socket`. Same sandbox, no
  writable state.
- `interpunct-heartbeat.timer`, `restic-backups-interpunct-db.timer`, and the host's
  `nix-gc.timer`.
