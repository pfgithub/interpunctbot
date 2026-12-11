# DOC3: old URLs of hidden pages keep working (report)

Built from `origin/main` at `0d29995`. This session may push only to `claude/cleanup-DOC2-review`. Main already contains that branch, so this work is pushed there as a fast-forward. The local branch is named `claude/cleanup-DOC3`.

## What changed

| commit    | what                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `e5177dc` | `website/redirects.json`: a redirect for each of the 40 hidden pages, which is every entry in `hidden-pages.json`. The DOC2 review said 39; it missed the `/help/depricated/settings/` index page. The redirects use the same mechanism as `/help/test/calculator`.                                                                                                                                                                                                                                                                 |
| `96085c2` | `check-links.mjs` has two new rules. (1) Every page in `hidden-pages.json` needs a redirect. Without one, the build fails with "hidden page … has no redirect in redirects.json". (2) A link to a hidden path is refused explicitly: "link to hidden page …". This covers site links, redirect targets and `interpunct.info` URLs in the bot's source. The redirect makes a hidden URL resolve, so the old check, which relied on the page being missing, would no longer catch such a link. `plans/docs-style.md` states the rule. |

## Where each URL goes

| old URL                                                                                                | redirects to                                                          |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `/help/depricated/settings/`                                                                           | `/help/configuration/`                                                |
| `…/settings/prefix`                                                                                    | `/help/settings/prefix/`                                              |
| `…/settings/commandfailuremessages`, `…/unknowncommandmessages`                                        | `/help/settings/show-errors/`, `/help/settings/show-unknown-command/` |
| `…/settings/discmoji`, `…/rankmoji`                                                                    | `/help/emoji/` (what their rename notices name)                       |
| `…/settings/events`                                                                                    | `/help/messages/`                                                     |
| `…/settings/lists`                                                                                     | `/help/customcommands/quotes/`                                        |
| `…/settings/logging`                                                                                   | `/help/log/`                                                          |
| `…/settings/namescreening`                                                                             | `/help/autoban/`                                                      |
| `…/settings/speedrun`                                                                                  | `/help/speedrun/`                                                     |
| `…/settings/autospacechannels`, `/help/depricated/spacechannels`, `/help/removed/channels-spacing`     | `/help/channels/`                                                     |
| `/help/log/{disable,download,enable,reset}`                                                            | `/help/log/` (the public "Logging (removed)" page)                    |
| `/help/removed/autodelete-restrict`                                                                    | `/help/autodelete/add/role/` (its notice says to use a role rule)     |
| `/help/removed/autodelete-bypass`                                                                      | `/help/autodelete/`                                                   |
| `/help/removed/{givetext,giverole,giveemoji}`                                                          | `/help/buttons/newpanel/` (the panel editor replaced them)            |
| `/help/removed/listroles`, `…/settings-listroles`                                                      | `/arg/role/` (how to give a role or find its ID)                      |
| `/help/removed/settings-permreplacements`                                                              | `/help/configuration/`                                                |
| `/help/removed/spyfall`, `/help/test/spooky`                                                           | `/help/games/`                                                        |
| `/help/test/help2`                                                                                     | `/help/help/help/` (the help command's page)                          |
| `/help/ticket/logs`                                                                                    | `/help/ticket/transcripts/` (what the notice says to use)             |
| `/help/ticket/info`                                                                                    | `/help/ticket/`                                                       |
| `/help/removed/{vote,vote2}`, `/help/owner/*`, `/help/test/{crash,error,success,warn,warn/eventually}` | `/help/` (there is no public page that matches)                       |

No public page lists removed commands, so the URLs without a match go to `/help/`.

## Checks

On `96085c2`, with Node 22 (this container has no Node 24):

- `npm run website:build`: 252 pages, links OK. The redirect pages are generated, for example `/help/log/reset/` → `/help/log/`.
- `npm test`: 1177 passed, 1 skipped.
- `npm run lint`, `npm run knip`, `npm run format:check`: pass.

I checked both new rules against the built site. Deleting the `/help/log/reset` redirect fails with "hidden page /help/log/reset/ has no redirect". Adding `/help/log/reset/` and `https://interpunct.info/help/ticket/info` links to `/help/log/` fails with "link to hidden page" twice. The redirect commit alone passes the old checker.

Not run on Postgres: nothing here touches the database.
