# interpunctbot

A Discord bot.

- `plans/` holds what is still true or still to do: when a piece of work finishes, remove its plan rather than marking it done (git history keeps it).
- User-facing docs text (command summaries, descriptions, arguments, examples, help pages) follows `plans/docs-style.md`.
- Code comments say what the code does and why, not its history ("changed from…", "used to…"); history belongs in commit messages.
- Every text a user sees comes from a catalog: the area's `strings.en.ts` (`ctx.t` for the person answered, `ctx.guildT` for what everyone sees); user- and server-written text goes through `userText`/`userPlain`/`userMarkdown`. See `plans/framework.md` 2.17.
- User text used as an object key goes through a `Map`, `Object.hasOwn` or a null-prototype object (`src/lib/safekeys.ts`, lint rule `local/no-proto-key-lookup`).
- Don't write to `strings/`.
- Threat model for components: Discord only delivers a component interaction whose custom_id is on the message it came from, and a modal submit only for a modal the bot opened, so a custom_id can't be forged; don't add checks against forged ids. Ids that come from user text, command arguments or stored settings still get checked against the guild.

## Commands

```bash
npm ci
npm test                 # builds, then runs every test (~2 min on 4 cores)
npx vitest run tests/scenarios/autodelete.test.ts
npx vitest run --project unit   # the unit tests alone: no build (~10 s)
npm run lint             # eslint (0 warnings allowed) + type-check of bot, tests, tools and demo
npm run knip
npm run format:check
```
