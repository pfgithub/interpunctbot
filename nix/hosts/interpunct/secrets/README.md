# Secrets (agenix)

Secrets are files encrypted with [agenix](https://github.com/ryantm/agenix) to the owner's
SSH key and the server's SSH host key. Only the `.age` files are committed; the server
decrypts them at boot into `/run/agenix/<name>` (root-only, tmpfs), and systemd hands them
to the services that need them (`LoadCredential`). Nothing secret is ever in the Nix store,
in an environment variable, or in git in plain text.

| file | content | used by | required |
|---|---|---|---|
| `discord-token.age` | the bot token (one line) | `interpunct.service` (credential `token`) | yes |
| `topgg-token.age` | top.gg API token | server count posts | no |
| `dbgg-token.age` | discord.bots.gg API token | server count posts | no |
| `healthchecks-url.age` | ping URL, e.g. `https://hc-ping.com/<uuid>` | `interpunct-heartbeat.timer` | no (no uptime alerts without it) |
| `restic-password.age` | restic repository password (random, 32+ chars) | nightly backup | no (no backups without it) |
| `restic-s3-env.age` | `AWS_ACCESS_KEY_ID=…` and `AWS_SECRET_ACCESS_KEY=…` lines | nightly backup | with the above |

A missing optional file just turns its feature off (`configuration.nix` checks with
`builtins.pathExists`). Keep a copy of the restic password somewhere off the server
(password manager): without it the backups can't be read.

## First-time setup

1. Put your SSH public key in `secrets.nix` (`owner`).
2. After NixOS is installed on the server, put its host key in `secrets.nix` (`host`):
   `ssh-keyscan -t ed25519 <server-ip>` (the part starting with `ssh-ed25519`).
3. Create each secret (opens `$EDITOR`; save the plain text, agenix encrypts it):
   ```
   cd nix/hosts/interpunct/secrets
   nix run ../../../..#agenix -- -e discord-token.age
   nix run ../../../..#agenix -- -e restic-password.age      # e.g. paste `openssl rand -base64 32`
   nix run ../../../..#agenix -- -e restic-s3-env.age
   nix run ../../../..#agenix -- -e healthchecks-url.age
   ```
   The token file must contain only the token (a trailing newline is fine).
4. `git add` the `.age` files (flakes only see tracked files), commit, deploy.

## Rotating the bot token

Reset it in the Discord developer portal (Bot → Reset Token), then:
```
nix run .#agenix -- -e nix/hosts/interpunct/secrets/discord-token.age   # paste the new token
git commit -am "Rotate bot token" && nixos-rebuild switch --flake .#interpunct --target-host root@<server>
ssh root@<server> systemctl restart interpunct
```
(agenix re-decrypts on activation; the restart makes the bot log in with the new token.)

## Re-keying

If the server is reinstalled (new host key) or someone's key changes: update `secrets.nix`,
then `nix run .#agenix -- -r` in this directory re-encrypts every file to the new recipients.

The repository is public. Encrypted secrets are safe to publish as long as the private keys
stay private, but if you'd rather not, keep this directory (or the whole host config) in a
private repository that imports this flake's `nixosModules.interpunct`.
