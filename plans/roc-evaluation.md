# Roc evaluation (Phase 9)

_2026-12-10. Tried with the Roc 0.1.0 release binary (`roc-linux_x86_64-0.1.0`, sha256 checked). Samples: `plans/roc-samples/`. Run one with `roc test plans/roc-samples/Connect4.roc`._

## What was tried

Five pieces of the bot, ported and tested with `roc test`. All compile on 0.1.0 and all their `expect` tests pass (about 40 ms per file).

| sample                  | ported from                                        | what it shows                                                   |
| ----------------------- | -------------------------------------------------- | --------------------------------------------------------------- |
| `Connect4.roc`          | `src/commands/fun/gamelib/connect4.ts`             | pure game rules, rendering, 4 tests                             |
| `RockPaperScissors.roc` | `src/fancy/user/persistent/rock_paper_scissors.ts` | a libfancy persistent element: state, render, click handler     |
| `RemindMe.roc`          | `src/fancy/user/commands/remindme.ts`              | a slash command whose effects are returned as data              |
| `Quote.roc`             | `src/commands/quote.ts` (`handleList`)             | argument parsing and picking a quote, with randomness passed in |
| `Ticket.roc`            | `src/commands/ticket.ts` (sketch)                  | a handler that needs one REST result before its next call       |

Fixing the first drafts took about 6 compile errors, and every message was clear: no implicit `I64`→`U64` conversion, `List.set` returns a `Try`, recursive types must be nominal (`:=`), an un-annotated local closure gets a structural `[Ok, Err]` type instead of `Try`. The compiler is fast: `roc check` takes about 3 ms per file, and running a file takes about 50 ms.

## Does it make the code cleaner?

**For pure logic and libfancy-style UI, yes, clearly.**

- Tag unions and exhaustive `match` replace `status: {s: "playing"}` objects, string unions and `x!` assertions. `connect4.ts` has a comment, "we're pretending state is a copy (even though it isn't…), it should be mutated". In Roc the state really is immutable, so there is nothing to pretend.
- Button handlers become data (`on_click: Pick(Rock)`) instead of closures. A tag can be written straight into a `custom_id`, so a click is routed correctly after a restart. libfancy needs a name registry plus a stored state blob to do that today.
- Tests live next to the code and run in milliseconds without the bot. The TS suite needs the whole bot and the fake Discord (~60 s).
- Effects as data (`RemindMe.roc`) make a command's behaviour a plain value you can compare: `remindme(ix, args) == [QueueEvent(…), Reply(…)]`.

**For I/O-heavy handlers it is no better, and sometimes worse.** The biggest files are the ones that `await` the most: `ticket.ts` (118 awaits), `settings.ts` (98), `channelmanagement.ts` (80), `role.ts` (60). Roc has no async. You can either:

1. call `!` effects from the platform that block. This reads like the TypeScript. Many events can still be handled at once, because the host decides how handlers run (see "Concurrency in the host" below).
2. return effects with continuations (`Ticket.roc`). This works today (it passes its test), but every `await` becomes a nesting level or a hand-written state machine.

Option 1 is the one to use; option 2 is only needed if the host can't suspend handlers.

Most guild settings writes become plain synchronous calls once Phase 7 moves to SQLite with `better-sqlite3`, so the DB part of this goes away. REST does not.

## Where it would cause problems

1. **We'd have to write the whole platform.** There is no Discord platform. The host (Zig or Rust) would need: events from the Phase 6 edge socket, REST through the edge (the edge already handles rate limits), SQLite, timed events, Prometheus metrics, structured logs, error reporting, and the usage counters. That redoes most of the Phase 4/6/7 infrastructure in another language before the first feature can move.
2. **Concurrency is the host's job.** Roc code can't run two of its own effects at once, so the host has to provide it (see "Concurrency in the host"). That is not a blocker.
3. **Stability.** 0.1.0 is the first release of a compiler rewritten from scratch. The syntax is completely different from alpha-4, so most Roc examples online and most of what LLMs learned are out of date (agents will write the old syntax). `test/` in the compiler repo is full of `issue_NNNNN` regression files. Building the compiler from source needs Zig 0.17.1 plus an LLVM bundle; the release binary is easier, and Nix would need its own package.
4. **Libraries we use from npm** would need replacing in Roc or going through the platform: `fuse.js` (fuzzy search), `js-yaml` (`goi.yaml`, `spyfall.yaml`; could be converted to Roc data at build time), `he`, `moment`/durations, Discord markdown and emoji parsing, and the HTTP fetches (pastebin, speedrun.com). JSON is now built in (`Json.parse` into typed records), so that caveat from the plan is gone.
5. **Two languages for a long time.** The docs generation (`src/DocsGen.ts`, `src/docs/sitegen.ts`), knip/eslint and the test harness stay in TS. The scenario tests are black-box, which is good: they keep working against a Roc bot unchanged.
6. **Embedding Roc in the Node bot,** to move logic over without a full platform, wasn't verified. The docs mention Vendr's `roc-esbuild`, but that targeted the old compiler. The new compiler builds wasm (`test/wasm`), so a Node host loading a Roc wasm module is plausible. It would still be a small custom platform.

## Combine Phases 8 and 9?

**Recommendation: don't migrate commands straight to Roc. Change Phase 8 so its output is "Roc-shaped" TypeScript, and keep Phase 9 as an optional, gated transliteration.**

Why not combine:

- Phase 8 can be incremental from day one: libfancy and the old router already live in one process, bridged by `SlashCommandManager.ts`. A Roc port can't move any feature until the platform exists, so it front-loads months of infrastructure work.
- Phase 8 also changes behaviour on purpose (buttons over reactions, tickets on threads, bug fixes). Doing that during a language change breaks the "one risky change at a time" principle.

Why the two-step cost is smaller than it looks: the expensive part of both migrations is the same restructuring. Imperative `await` chains (`await confirm(...)`, awaited button loops, channel → message → DB sequences) have to become state + messages + render + effects. Do that once in Phase 8, in TS, and a later Roc port is mostly mechanical. The samples show this: `RockPaperScissors.roc` maps almost line for line onto the libfancy version.

Concretely, add to Phase 8:

- Handlers are `(state, event) → {state, effects}` and don't import `client` or `globalKnex` (this is also Code quality item 6).
- Buttons and select menus carry a serialisable message (a tagged union in the `custom_id`), not a closure.
- Effects are data (`queueEvent`, `reply`, `rest`) run by the framework. Multi-step flows are explicit state machines.
- Discriminated unions and `assertNever` everywhere, no `!`.
- Pure logic gets fast unit tests.

Gate Phase 9 on: a second Roc release without breaking changes to what we use, and a working spike. The spike would be a small Zig/Rust host behind the edge serving one command (`remindme` or rock-paper-scissors), with the scenario tests passing against it. If the gate isn't met, Phase 8's TypeScript is already the clean version.

## Concurrency in the host

_Added after a follow-up question: can't the platform do Zig-style async itself?_

Yes. What Roc 0.1.0 lacks is concurrency _inside the language_: an app can't say "run these two effects at the same time and give me both results". Running many handlers at once is the host's business, and nothing stops a host from doing it:

- A hosted function (`Rest.post!`, `Db.get!`) is a plain C-ABI call from compiled Roc into the host. Roc doesn't care what happens inside it, including a context switch.
- Reference counts are atomic wherever a value can be seen by the host (`design.md`, "Reference counts are atomic today because the host may share a Roc value across threads"). So running handlers on several OS threads, or on fibers spread over threads, is safe.
- Allocation goes through host functions (`roc_alloc`/`roc_dealloc`), so the host can give each event its own arena.

Two ways to build it:

1. **A thread pool with blocking I/O (recommended).** Each event runs on a worker thread, and effects block that thread. At our volume (a few interactions a second plus cheap message events, all REST going through the edge) a pool of 32–64 threads is plenty, and it's the least clever option. Debuggers and stack traces work normally.
2. **Fibers on Zig's `std.Io`.** Zig 0.17 has `io.async` / `io.concurrent` with an io_uring backend that runs fibers (`std/Io/Uring.zig`, `std/Io/fiber.zig`). Each event would run on its own fiber, and a hosted effect would start the I/O and switch away. This is the Zig-style async you described. It handles tens of thousands of waiting handlers, which we don't need. It also builds on a brand-new part of Zig's (pre-1.0) standard library.

Either way:

- **Concurrency inside one handler** isn't in the language. Add batch effects to the platform for the few places that need it, e.g. `Rest.all!(List(Request)) => List(Response)`, which the host runs in parallel.
- **The 3-second interaction deadline** gets easier: the host knows when a handler hasn't answered after ~2.5 s, and can send the deferred response itself.
- **A `crash` in one handler must not kill the bot.** Roc's contract says the host never returns to the crashed code: a platform host normally exits, while the compiler's own hosts longjmp out. We'd do the same, abandoning that handler's stack (a longjmp on a thread, or dropping the fiber). With a per-event arena that frees everything the handler allocated. The one leak is refcounts on long-lived values shared between events. The rule that avoids it: handlers share no Roc values. Long-lived state lives in the host or the DB, and each event gets its own copy.
- **Stack overflow** needs guard pages on every handler stack. OS threads have them; fiber stacks must be mmapped with them.

Would it turn out badly? Not with the thread pool: it is ordinary, well-understood host code. The fiber version is where it could go badly, for three reasons: it's new code in a pre-1.0 library, a crash means abandoning a suspended stack, and debugging is hard. That would only pay off at a scale we don't have. So concurrency is not a reason to wait for Roc. The reasons left are the cost of writing the platform and keeping Phase 8's behaviour changes separate from a language change.

## What async looks like to Roc code

_Sample: `plans/roc-samples/async/`, a platform API (`Io.async!`, `Future.await!`, a few `Rest.*!` calls) and a ticket handler written against it. `roc check app.roc` passes on 0.1.0. There is no host yet, so it has not been run._

A platform can give Roc apps Zig-style `async`/`await` today. Hosted functions may be generic as long as the type variable sits inside a `Box`. A boxed closure has one calling convention for every type, so the host can run it on another fiber or thread. The platform wraps the raw `Box` calls in a typed API:

```roc
create_ticket! = |guild_id, creator| {
	member_f = Io.async!(|{}| Rest.get_member!(guild_id, creator))   # starts now
	channel = Rest.create_channel!({ guild_id, name: "ticket-${creator}", parent: "123" })?
	member = member_f.await!()?                                       # typed: Try({ nick : Str }, [RestErr(Str)])
	_ = Rest.send!(channel.id, "Ticket opened by ${member.nick}")?
	Ok("Ticket created: <#${channel.id}>")
}
```

Better than TypeScript:

- **Sequential is the default and has no extra syntax.** There is no `await` on every call, and no floating-promise bug class (a forgotten `await` that silently drops an error).
- **No data races by construction.** A closure passed to `async!` can't reassign the caller's `$vars` (a compile error), and values are immutable. Zig's `io.async` lets both sides share mutable state.
- **No `io` parameter to thread through every function,** unlike Zig: effects come from the platform.
- **Typed errors survive the hop.** `await!` returns the closure's exact `Try`, so `?` works.
- **The host can scope futures to the event.** When a handler finishes, the host cancels or drops anything it never awaited. Zig asks you to write `defer future.cancel(io)`; Roc has no `defer`, so the host doing it is the right fit.

Rough edges found:

- **The raw primitives can't be hidden yet.** `Future.await_raw! : U64 => Box(a)` lets the caller pick any `a`, so calling it directly with the wrong type would be memory-unsafe. Apps use the typed wrappers, but nothing found so far stops an app from importing the raw function. A lint or review rule would cover it, since there is only one app.
- **There is no `List.map!` in 0.1.0,** so fanning out over a list is a `for` loop. A platform helper `Io.all! : List({} => a) => List(a)` hides that.
- **`Future(a)` needs a phantom field** (`result : [Never(a), Pending]`) to mention `a`. This is a workaround; I didn't check whether a plain unused type parameter is allowed.
- **Each `async!` allocates a boxed closure.** At our volume that doesn't matter.
- **The host side is still to be written:** spawning, an `await!` that suspends the caller, and passing a `crash` in spawned work on to its event. This is probably the work the docs mean by pieces "planned for after 0.1.0" for platform authors. The language side already type-checks.

Verdict: the developer experience is good, arguably better than our TypeScript. Concurrency is no longer an argument against Roc; the cost of writing the platform still is.

## Before/after: better, worse, about the same

_Samples: `plans/roc-samples/examples/` (`roc test`), `plans/roc-samples/async/autoclose.roc` (`roc check`)._

**Clearly better**

- **Button keys** (`ButtonKey.roc` vs `tictactoe.ts` `parseInteractionKey`). Today the key is a `|`-joined string read back with `split`, `b as GameKind` and `+c`, then looked up as `Game<any>`. In Roc, the key is a record holding a closed union of every game's actions, written with `Json.to_str` and read with `Json.parse`. A forged or outdated key fails to parse instead of being cast. Adding a game makes every `match` that misses it a compile error. Catch: JSON is wordy (56 bytes for a tic-tac-toe move), and Discord allows 100 bytes per `custom_id`.
- **Game state** (`Connect4.roc`): no `!` assertions, no "tile was not found but it must be" throws, no pretend copies.
- **Commands that return effects** (`RemindMe.roc`): the whole behaviour is one value you can compare in a test.

**About the same**

- **Load setting → change → save → reply** (`autoclose.roc` vs `ticket.ts` `ticket autoclose`). Line for line the same shape.
- **String parsing with split/filter** (`Quote.roc` vs `quote.ts`).

**Clearly worse**

- **Regex work** (`Markdown.roc` vs `quote.ts` `escapeMarkdown`). Roc 0.1.0 has no regex, so two `.replace(/…/g)` lines become a 20-line byte scan. The bot has ~100 regex uses (Discord markdown, mentions, durations, emoji).
- **Index and number arithmetic** (`Connect4.roc`). `board.tiles[y][x] = tile` becomes `row.set(x.to_u64_wrap(), …) ?? row`, then `board.set(y.to_u64_wrap(), new_row) ?? board`. Numbers never convert implicitly (`I64`↔`U64`), and every list write returns a `Try`.
- **Stored JSON round trips drop unknown fields.** Parse a settings blob into a record, change it, `Json.to_str` it: any field the Roc type doesn't list is gone. TS's `{...obj}` keeps it. Every stored blob needs a complete type. That's Code quality item 3 anyway, but a forgotten field is silent data loss.
- **npm libraries:** `fuse.js` and YAML have no Roc equivalent.

## JSON and loose Discord payloads

_Samples: `plans/roc-samples/json/`. Results on 0.1.0:_

| case                                                      | result                                                   |
| --------------------------------------------------------- | -------------------------------------------------------- |
| unknown fields, nested arrays and objects included        | skipped ✓                                                |
| optional field missing (`Try(Str, [Missing])`)            | `Err(Missing)` ✓                                         |
| field present as `null` (Discord: `"nick": null`)         | **the whole parse fails** with the built-in types        |
| a field we read changes type (`"id": 1` instead of `"1"`) | the whole parse fails                                    |
| new enum value (channel type 99)                          | fails if decoded as a tag union; fine with a custom type |

Fixes, using custom parsers (a nominal type with `parser_for`), all tested:

- **`Nullable(a)`, generic:** accepts `null` or an `a`. Discord's "optional and nullable" fields become `Try(Nullable(Str), [Missing])`.
- **`ChannelType := [Text, Voice, …, Other(U8)]`:** unknown numbers become `Other(n)` instead of an error. Use this for every Discord enum: channel, component and interaction types.
- **`LenientText`:** if the value doesn't parse, skip it and give `Unreadable` instead of failing the payload. I could only write it for one concrete inner type. The generic version needs the JSON skip function, which isn't part of the format-generic parser interface, and the JSON format types can't be named in user code. So it would be one small type per lenient field, or a request upstream.

Rules for the bot:

1. **Decode only the fields a feature reads.** Unknown fields are free, so most Discord changes don't touch us.
2. **Every Discord enum is a custom type with `Other(n)`.**
3. **Every field Discord documents as optional or nullable is `Try(Nullable(a), [Missing])`.** This is the main thing to get right. Built-in types reject `null`.
4. **Decode per event, in the platform's dispatch.** A payload that fails is logged and counted, and that one event is dropped, so the bot keeps running. Today TS doesn't validate at all (`discord-api-types` are only types): a changed field shows up later as an `undefined` crash inside a handler. Failing at the edge with a counter is better, as long as the decoded types are loose.
5. **Lenient fields only where a feature works without the value.**
