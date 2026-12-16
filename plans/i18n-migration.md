# Moving every text to a catalog

Every text a user sees comes from a locale's catalog (src/bot/framework/i18n.ts; the rules are in plans/framework.md, "Text and locales"). English is the only locale. This plan is the move of each area's texts into its catalog; it is removed once `Legacy` is `never` and every folder is in eslint.config.mjs's `LOCALIZED`.

What each area's move must keep: **the bot says exactly what it said before.** No snapshot changes, no text edits, no rewording, no fixing typos on the way (a separate commit can do that later). The tests are the check: never run vitest with `-u`.

## Left to move

- the framework's own texts (src/bot/framework/: errors, requires, argument errors, asking, paging, naming, drafts, elements, design checks, the docs renderers' words), src/bot/dispatcher.ts and the other bot files, src/bot/site/ (the website's generated pages)
- each feature (src/bot/features/<name>/)
- then: `Legacy` becomes `never` (i18n.ts), the `LOCALIZED` list becomes `src/**`, and the test-only pseudo-locale scenario

## How an area moves

Its texts go in its `strings.en.ts` (a feature's: `src/bot/features/<name>/strings.en.ts`, already there and in the catalog as `t.<name in camelCase>`; the framework's: `src/bot/framework/strings.en.ts`, `t.framework`).

### The catalog file

```ts
export const en = defineCatalog({
	slowmode: {
		/** the command's docs (docs markup) */
		description:
			"Set the slowmode of this channel or another to any time up to 6 hours, like 5s or 45m.",
		args: {
			duration:
				"How long members wait between messages, like 5s or 45m, up to 6h (0s turns it off)",
		},
		textOnly: "Slowmode can only be set on text channels.",
		isNow: (channel: Text, duration: string) =>
			md`Slowmode in ${channel} is ${duration} now.`,
		undo: "Undo",
	},
});
```

- Group by command, panel or file, as the code is grouped. Name entries by what they are (`notTextChannel`, `undo`), not by their words.
- A plain string is `Plain`: shown as it is in a label, a title or a description, and **escaped** where it goes into markdown (as `fail("…")` and markup`${"…"}` escaped a string before). Use one where the code passed a string literal to `fail`, `reply`, `message`, `label`, a description, `textBlock`, an embed field and the like.
- `md`…`` is markdown: its own words are not escaped, values in it are (a string, a Plain, a number), a `Text` value is kept with its pings. Use it where the code had `raw("…")`, `raw(`…${x}…`)` or markup`…`.
- `plain`…`` is a Plain with values in it (labels with a count: plain`Rules (${n})`). Nothing is escaped.
- A text with values is a function. Its parameters are the values (typed: `Text` for a mention or markdown made elsewhere, `string` or `number` for plain values). Keep the whole sentence in the catalog: never build one from pieces in the code ("Usage: " + x), as another language orders words differently.
- Plurals: `const plural = pluralsOf("en");` at the top of the strings file, then `plural(n, { one: plain`${n} rule`, other: plain`${n} rules` })` inside a catalog function. Code outside the catalog that needs one uses `ctx.t.framework.format.plural`.
- Docs markup (`{Heading|…}`, `{Command|…}`) is a plain string: docs markup is rendered by the docs code, not escaped.
- A short comment says where the text shows when the name doesn't.
- `strings.en.ts` imports only `../../framework/i18n` (and `../../framework/markup` for `Text`/`mention`): the catalog is loaded before the features.

### The code

| before                                                                                                                                       | after                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `fail("Slowmode can be at most 6 hours.")`                                                                                                   | `fail(ctx.t.channels.slowmode.tooLong)`                                                                             |
| `raw(`Slowmode in <#${id}> is ${d} now.`)`                                                                                                   | `ctx.t.channels.slowmode.isNow(channelMention(id), d)`                                                              |
| markup`Rolled ${n}`                                                                                                                          | `ctx.t.fun.rolled(n)`                                                                                               |
| `button({ label: "Undo", … })`                                                                                                               | `button({ label: ctx.t.channels.undo, … })`                                                                         |
| `description: "…"` in `command()`, `arg.*()`, `docsPage()`, `slashGroup()`, `errorPage()`, `hiddenDocs()`, a settings area, a message action | `description: (t) => t.channels.slowmode.description` (a `Localized`: read when shown, in the locale it's shown in) |
| `examples: ["slowmode 45 minutes"]`                                                                                                          | `examples: (t) => t.channels.slowmode.examples`                                                                     |
| `arg.oneOf({ values: { on: "On" } })`                                                                                                        | `values: { on: (t) => t.x.on }`                                                                                     |
| `durationFormat(ms)`, `plural`, `humanList`, `ordinal`, `auditReason` from src/lib                                                           | `ctx.t.framework.format.duration(ms)`, `.plural`, `.list`, `.ordinal`, `.auditReason`                               |
| markup`${member.name}` (a user's text, escaped)                                                                                              | `userText(member.name)`, or a value passed to a catalog function (escaped there)                                    |
| `label: role.name`                                                                                                                           | `label: userPlain(role.name)`                                                                                       |
| `raw(storedReply)` (a server's own markdown)                                                                                                 | `userMarkdown(storedReply)`                                                                                         |
| `"✅"` where a Plain goes                                                                                                                    | `fixedText("✅")` (no letters: emoji, digits, symbols)                                                              |
| `raw(a.markdown + "\n" + b.markdown)`                                                                                                        | `joinText([a, b], "\n")`                                                                                            |
| ``raw(`<#${id}>`)``                                                                                                                          | `channelMention(id)`; users and roles: `mention({ user: id, ping: false })`                                         |
| `warning("…")`, `withWarnings(["…"])` (a string there is markdown)                                                                           | an `md` entry                                                                                                       |
| `retired("old", "markdown")`, `inOnePlace("what", cmd, "after")`                                                                             | `retired("old", async (ctx) => ctx.t.x.instead)`, `inOnePlace((t) => t.x.what, cmd, (t) => t.x.after)`              |

- **Which catalog:** `ctx.t` answers the user (replies, private or public, panels, buttons, modals). `ctx.guildT` is for what is posted for everyone rather than in answer: a welcome, a log entry, a ticket channel's messages, a pinned-at-bottom repost, an audit log reason. A timed event's or an event hook's ctx has only the server's.
- A function that renders text and has no ctx takes one (`ctx: Ctx`) or the catalog (`t: Catalog`). An element's `render(state, ctx)` gets the ctx from the framework: add the parameter.
- What is not text stays in the code: custom_ids, docs paths, command names and aliases, text syntax keywords (`channel`, `->`), setting keys, log messages, `Error` messages that only reach the logs, metrics names.
- Values computed for the user (a count, a duration, a list of names) are passed to the catalog function, which writes the sentence.
- Tests: a unit test whose function now takes a catalog passes `en` from src/bot/catalogs.ts. Tests keep their expected texts.

## Checking an area

1. `npx tsc --noEmit -p .` and `npx tsc --noEmit -p tests` pass.
2. Nothing in the area is a `Legacy` string: set `export type Legacy = string;` to `never` in src/bot/framework/i18n.ts, run `npx tsc --noEmit -p . 2>&1 | grep '<the area's folder>'` (other areas' errors don't matter), and expect no line; put `string` back.
3. `npx eslint --rule '{"local/no-unlocalized-text":"error"}' <the folder>` reports nothing; then add the folder (`"src/bot/features/<name>/**"`) to `LOCALIZED` in eslint.config.mjs, and `npx eslint --max-warnings 0 <the folder>` passes.
4. `npx tsc` (builds `built/`, which the scenario tests run), then the area's scenario tests (`npx vitest run tests/scenarios/<…>`), `npx vitest run tests/gen-docs` (the docs, word for word) and `npx vitest run --project unit`: all pass, with no snapshot written.
5. `npx prettier --write` on the changed files.
6. One commit for the area.
