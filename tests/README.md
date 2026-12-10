# Tests

```
yarn test          # build (tsc) + run everything
yarn test-watch    # vitest watch mode
npx vitest run tests/scenarios/autodelete.test.ts
```

Needs Node 24 or newer (production still uses an older Node until Phase 2 of `plans/modernization.md`).

## How it works

The scenario tests don't mock discord.js. They run the **real bot** (`built/index.js`,
compiled by `tests/harness/global-setup.ts`) as a child process against a **fake
Discord** (`tests/harness/fake-discord.ts`). The fake speaks the actual REST API and
the gateway protocol. Tests:

1. build a world: `discord.createGuild()`, `guild.addChannel()`, `guild.addRole()`, `guild.addMember()`, then `discord.deliverGuild(guild)`
2. make things happen: `discord.userSends(channel, user, "ip!test")`, `webhookSends`, `userPins`, `userDeletes`, …
3. assert on what the bot did over REST: `discord.waitForBotMessage(channel, { after })`, `discord.waitForCall(pred)`, `discord.callsSince(mark)`

Because the tests only see the Discord protocol, they keep working unchanged
when the bot moves from discord.js to `@discordjs/core` / libfancy.

`useBot()` (in `tests/harness/bot.ts`) gives each test **file** its own fake
Discord, temp config dir (`INTERPUNCT_CONFIG_DIR`), fresh migrated SQLite database and
bot process. Tests in a file share the bot, so **each test creates its own guild**.

### Things to know

- **Ordering:** use `const start = discord.mark()` before acting and pass `{ after: start }`
  when waiting. Don't use `Date.now()` for ordering, because two calls can land in the same millisecond.
- **Unimplemented routes fail the test.** If the bot calls a REST route the fake doesn't
  implement, the test fails and names the route. Add it to `installRoutes()` with
  realistic behaviour, including Discord's error codes (10008 Unknown Message, 50013 Missing
  Permissions, …).
- **Changes after delivery are events.** Once a guild is delivered, `addRole`, `addMember`,
  `addChannel` and `setRolePermissions` dispatch the matching gateway events (`GUILD_MEMBER_ADD`
  etc.), the same as real Discord. A second `GUILD_CREATE` is ignored by discord.js.
- **Snapshots:** pass bot output through `discord.redact()`, which replaces snowflakes with
  stable names like `<user:member>` and `<channel:auto>`.
- **No network:** `tests/harness/no-network.cjs` is preloaded into the bot and refuses
  any non-localhost connection.
- **Database:** `bot.query(sql, bindings)` reads the bot's SQLite database. For example, the
  `errors` table shows what the bot would have reported in production.
- **Bot output** is printed when a test fails. `bot.output()` has all of it.

### Pinning current behaviour

The goal of these tests is to pin down **what the bot does today**, so that
modernization doesn't change behaviour by accident. Behaviour we know is wrong is still pinned, with a name that says so:

- `KNOWN BUG: …`: wrong behaviour. Fixing the bug means flipping the assertion.
- `NOISY: …`: correct for users, but it logs errors that shouldn't be logged.

The only code changes made for testability are two env vars, both no-ops when unset:
`DISCORD_API_URL` (`bot.ts`) and `INTERPUNCT_CONFIG_DIR` (`src/config.ts`, `src/db.ts`).
