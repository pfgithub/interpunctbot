# Security

Goal: nobody can get the bot token, and nobody can make the bot ping `@everyone` or roles, or act outside a server's permissions. Pinned in `tests/scenarios/security.test.ts` and the edge's policy tests.

## Token isolation

The process that parses untrusted input never has the token. A bot compromise then needs a second exploit (into another Unix user) to get it. Wired in `nix/module.nix`.

- **edge** (`src/edge/`, user `interpunct-edge`, the only unit with the token credential via `LoadCredential`): runs the gateway shards and a REST proxy. It forwards gateway dispatches to the bot processes over a unix socket, and accepts REST requests from them over a second socket, adding the token when the policy allows the request.
- **bot** (user `interpunct`, no access to the token file or the edge's `/proc`): all command and parsing code. It can't talk to Discord except through the edge.
- **The REST proxy is a policy layer** (`src/edge/policy.ts`), so a compromised bot still can't do everything the token allows:
    - a route allowlist: the route table (`src/edge-protocol/discord-routes.ts`), which is also the only way the bot calls Discord (`src/transport/discord-rest.ts`), so it lists exactly the routes features use (messages, reactions, the channel, role and member edits features need, interactions, application commands for the startup sync). Everything else is refused (e.g. `PATCH /users/@me`, `DELETE /guilds/:id`, application edits). The route Discord sees must be the route checked: a path or query with a character outside RFC 3986's (a `#` would make an HTTP client drop the rest), an empty, `.` or `..` segment, or an encoded `/` is refused, and the upstream URL is built from the checked path. An id param must be an id as Discord writes it (no leading zero or escapes), so each id has one rate-cap key;
    - mentions: `parse: ["roles"]` is refused (role pings name their roles), and pings of `@everyone` or a role (in the content or a components v2 message's text) are capped per channel per hour (an answer to an interaction counts in the channel it was used in): over the cap the message goes out without the ping. A file upload's message is checked in its `payload_json`; any other form field is refused, since Discord would read it unchecked. The edge sends the body it checked with its own Content-Type: JSON as it re-serialized it, multipart written again under a boundary of its own (a Content-Type that names a parameter twice is refused), so a second boundary, a preamble or an epilogue can't carry another message. An interaction response of a type the bot doesn't send is refused, as are `allowed_mentions.roles` entries that aren't strings;
    - refused requests go to metrics and alerts, never message content.
- Interaction responses use interaction tokens (`/interactions/:id/:token/callback`, `/webhooks/:app/:token`), which work without the bot token; the edge forwards them.
- Keep the edge small, with few dependencies, pinned and audited: if it is compromised, the attacker has the token.
- systemd hardening for every unit: `DynamicUser`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `NoNewPrivileges`, an empty capability set. The bot-listing tokens, the heartbeat URL and the backup's keys are separate credentials, each loaded only by the unit that uses it (`nix/module.nix`).

## Rules in the code

- **No pings by default.** Every send carries `allowed_mentions`; a send that should ping says whom (`users: [id]`, `roles: [id]`). User-written content never gets `parse: ["everyone"]` unless the user had Mention Everyone in that channel when it was set. The fake Discord fails a test whose bot message would ping without `allowPings()`.
- **No prototype lookups.** A table indexed by user-controlled text is a `Map` or a null-prototype object (`src/lib/safekeys.ts`), enforced by the `no-proto-key-lookup` lint rule; tests feed `__proto__`, `constructor` and `toString` into commands, help and button ids.
- **Node flags** for the bot processes (`nix/node-flags.json`, which the launcher passes on to the processes it starts): `--disable-proto=delete`, `--disallow-code-generation-from-strings` (the test harness adds the latter on Postgres only, as `better-sqlite3` builds rows with `new Function`).
- **No eval, no `vm`, no `child_process` outside the launcher, no `new RegExp` from user input, no raw SQL from user input, no inbound HTTP** other than `/metrics` on 127.0.0.1.
- **Role grants** (quickrank, role buttons, panels, tickets) never give a role the granter couldn't give in Discord: they need Manage Roles and the role must be below their highest role (`src/bot/framework/roles.ts`).
- **No message content** in error reports or logs. Error reports keep ids only, for 30 days.

## Operations

- Token rotation (`plans/deploy-runbook.md`, "Secrets"): reset it in the developer portal, replace the root-only token file, restart the edge. Do it when moving servers and whenever anything looks off.
- `config/config.json` and `config/knexfile.json` are git-ignored; GitHub secret scanning makes Discord revoke a leaked token.
- The host: SSH keys only, firewall closed except SSH, automatic security updates.
- Security reports: `interpunct.security@pfg.pw` (also in `/.well-known/security.txt`).
