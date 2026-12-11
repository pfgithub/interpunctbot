# C0: the mechanical split

_Branch `claude/cleanup-C0`. `plans/framework.md` §3.2: the shared files split by feature with pure moves, so each Stage C group owns whole files._

## Commits

| commit               | what                                                                                                                                                                                                                                                |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pin test             | `tests/scenarios/registration-order.test.ts`: starts the built bot in docs mode with a preload (`tests/harness/dump-registration.cjs`) that dumps the registries after the first tick                                                               |
| index.ts             | `src/lib/errors.ts`, `src/events/{activity,autoban,welcome,autodelete,quickrankReactions,customCommands,errorChannel}.ts`, `src/commands/removed.ts`; index.ts keeps the wiring and `onMessage`. Nothing imports the entry module (`".."`) any more |
| channelmanagement.ts | `channels.ts`, `send.ts`, `channelsDocs.ts`, `autodeleteText.ts`, `messagesDocs.ts`, `welcome.ts`, `pinbottom.ts`; `stripMentions` → `src/lib/text.ts`                                                                                              |
| slash table          | `src/slash/<name>.ts` per top-level command, `src/slash/opt.ts`; `slash_command_router` is the merge, same order                                                                                                                                    |
| messages.ts          | `src/messages/{arguments,emoji,failure,settings,logging,speedrun,fun,lists,channels}.ts`; messages.ts keeps the helpers, `role`, `nd`, and the merge                                                                                                |
| pin test as sets     | old-router registries compared sorted (see below)                                                                                                                                                                                                   |
| fun.ts               | `fun/{simple,members,msgtools,vote,randomword,remindme,minesweeper,eval,settings,gamesDocs}.ts`                                                                                                                                                     |
| createTimer          | `src/commands/fun/helpers.ts` → `src/lib/timer.ts` (file move)                                                                                                                                                                                      |
| tictactoe.ts         | `src/lib/{buttons,gameTypes}.ts`, `buttongames/{core,registry,ttt,circlegame,calculator,gamelibgames,commands,debug}.ts`, `src/commands/{panels,buttonroles,ticketbutton}.ts`                                                                       |
| merge main           | M1's index.ts changes carried into `src/events/welcome.ts`; DOC1's help changes update the snapshot                                                                                                                                                 |

`fun.ts`, `channelmanagement.ts` and `tictactoe.ts` now hold only imports. Their import order is the old registration order.

## Not pure moves (each in its commit message)

- `serverStartTime` is assigned in the ready handler. An imported binding can't be assigned, so that line moved into `markServerStart()` in `src/lib/errors.ts`.
- `guildMemberAdd` did autoban and then the welcome message. Its two halves are now `autobanOnJoin` (events/autoban.ts) and `welcomeOnJoin` (events/welcome.ts), called in the same order from index.ts. The bodies of the goodbye listener and the pin-cancel listener became `goodbyeOnLeave` and `cancelAutodeleteOnPin`. The listeners themselves stay in index.ts.
- Declarations are exported with an added `export { … }` line, never by editing the declaration. Each new file's unused imports were dropped (found with `tsc --noUnusedLocals`).
- `src/messages/channels.ts`: `messages.ts` wasn't linted before, and in `src/` one `!=` trips eqeqeq. It got a disable comment instead of an edit.
- A slash route is now `export const play: SlashCommandRoute = {…}` (one indent less).

## Registration order

- **Exact, unchanged across every split:** the slash sync payload and its order, the slash forms, and the interaction and modal handler prefixes (`CONFIRM, boo_btn, NONE, TESTSAFEMODE, GAME, GRANTROLE, MSGACT, SENDMSG, EDITMSG, CREATETICKET, fancylib`). The game registry has all eleven kinds at runtime (checked after load, since the click path and the games import each other).
- **Same entries, insertion order changed (fun.ts, tictactoe.ts):** the old router's `globalCommandNS`, `globalDocs` and `globalCommandHelp`. Nothing reads them in order. Text lookup and sitegen sort them; help, the docs fallback and SCM look them up by key. The startup "Sub-command does not have a command" warnings are pinned as a sorted list and haven't changed. No test matches the framework's clash error text. The orchestrator decided this: the test compares these three sorted (commit `175edc4`, regenerated before any move that changes the order). Before that decision, the channelmanagement split kept the exact order by giving `send` and the two docs index pages files of their own.

## Who owns what now (Stage C)

Shared, owned by no group (ports change only their own one-line entries): the import lists in `index.ts`, `src/commands/fun.ts`, `src/commands/channelmanagement.ts` (it also re-exports `printrule` for B2.1's `/autodelete list`) and `src/commands/fun/buttongames/tictactoe.ts`; the merge lists in `SlashCommandManager.ts` and `messages.ts`.

Framework/infrastructure, not a group's: `src/lib/{errors,text,timer,buttons,gameTypes}.ts`, `src/slash/opt.ts`, `src/events/{activity,errorChannel}.ts`, `src/messages/{arguments,emoji,failure}.ts`.

| group                    | files                                                                                                                                                                                                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B2.1                     | `src/fancy/user/commands/autodelete/**`, `src/bot/features/autodelete/**`                                                                                                                                                                                                                                       |
| B2.2                     | `CREATETICKET` in `src/commands/ticket.ts` (see G5)                                                                                                                                                                                                                                                             |
| B2.3                     | `src/commands/fun/buttongames/{core,registry,ttt,circlegame,calculator,gamelibgames,commands,debug,battleship,infinite_tictactoe}.ts`, `src/commands/fun/gamelib/**`, `src/commands/fun/{goi,trivia,randomword,gamelibgames,gamesDocs}.ts`, `src/slash/play.ts`. What's left of `core.ts` afterwards goes to G3 |
| G1 autodelete text       | `src/commands/autodeleteText.ts`, `src/events/autodelete.ts`, `src/autodeletePause.ts`, `src/fancy/user/commands/autopublish/**`                                                                                                                                                                                |
| G3 panels & button roles | `src/commands/{panels,buttonroles}.ts`, `src/commands/fun/buttongames/paneleditor.ts`, `src/RequestManager.ts`, `src/slash/{panel,button,give}.ts`                                                                                                                                                              |
| G4 custom commands       | `src/commands/{quote,customcommands}.ts`, `src/events/customCommands.ts`, `src/messages/lists.ts`, `src/slash/command.ts`                                                                                                                                                                                       |
| G5 tickets               | `src/commands/{ticket,ticketbutton}.ts`, `src/slash/ticket.ts`                                                                                                                                                                                                                                                  |
| G6 quickrank             | `src/commands/role.ts`, `src/events/quickrankReactions.ts`, `src/slash/{rank,quickrank}.ts`                                                                                                                                                                                                                     |
| G7 settings & autoban    | `src/commands/settings.ts`, `src/commands/fun/settings.ts`, `src/events/autoban.ts`, `src/messages/settings.ts`, `src/slash/set.ts`                                                                                                                                                                             |
| G8 channel tools         | `src/commands/{channels,send,channelsDocs,removed}.ts`, `src/fancy/user/commands/spoiler.ts`, `src/messages/channels.ts`, `src/slash/{slowmode,purge}.ts`                                                                                                                                                       |
| G9 messages              | `src/commands/{welcome,messagesDocs,pinbottom}.ts`, `src/events/welcome.ts`, `src/commands/fun/msgtools.ts`, `src/messageActions.ts`, `src/slash/msgs.ts`                                                                                                                                                       |
| G10 fun                  | `src/commands/fun/{simple,members,vote,remindme,minesweeper,eval}.ts`, `src/fancy/user/commands/remindme.ts`, `src/messages/fun.ts`                                                                                                                                                                             |
| G11 meta                 | `src/commands/{help,about,test,apdocs,emoji,logging,speedrun}.ts`, `src/fancy/user/commands/diagnose.ts`, `src/MessageBuilder.ts`, `src/messages/{speedrun,logging}.ts`, `src/slash/{help,ping,test}.ts`                                                                                                        |

Notes for the ports:

- `src/commands/removed.ts` (G8) also holds the old-name aliases `messages set welcome`/`settings events …` (G9's commands) and `log download`/`resetLog` (G11's). They were there in index.ts. Whoever ports those commands drops the aliases' lines or keeps them as their own aliases.
- `src/lib/buttons.ts` imports `clearRequest` from `src/RequestManager.ts` (G3), as the code in tictactoe.ts did. G3's port or D1 removes the dependency.
- Cross-group imports that remain (as before the split): `registry.ts` (B2.3) → `paneleditor.ts` (G3); `panels.ts` (G3) → `core.ts`; `events/customCommands.ts` (G4) → `paneleditor.ts` (sendpanel); `pinbottom.ts` → `welcome.ts` (both G9); `fun/trivia.ts` → `speedrun.ts` (G11).
- `docs/sitegen.ts` and `tests/` were not split. Test file ownership is as in `plans/framework.md` §3.3.

## Found, not fixed

- Known bug 22 (`Database.addError` is a no-op) is still there. Removing it changes code, so it isn't a move. It is called from `src/events/autoban.ts` and `src/events/welcome.ts`; G7/G9 or D1 should remove it.
- Known bug 8 (`createTimer`'s list) now lives in `src/lib/timer.ts`.

## Checks

At every commit: `npm test`, `npm run lint`, `npm run knip`, `npm run format:check`. Final: 519 tests on SQLite, after merging main at `209f6c0`. I didn't run Postgres: no database code changed (only `src/Database.ts`'s import line).
