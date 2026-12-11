# Phase 5: docs & website (progress report)

Session 3, 2026-12-10. Everything below is on `main`.

## What landed

| commit               | what                                                                                                                                                                                                                                                                                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `22950f6`            | Slash descriptions registered as plain text (`dgToPlain`, `slashPlainText`); `boot.test.ts` fails if any registered description or option description contains `{`, and snapshots all of them. `/ticket welcome` no longer says "Do {Command\|ticket welcome} to unset".                                                                                 |
| `1fafa5e`            | `src/docs/sitegen.ts`: generates one page per docs page / command from the bot's own registry (`globalDocs`, the new `globalCommandHelp`, the registered slash commands). Link checker `website/scripts/check-links.mjs`. Redirects (`website/redirects.json`). GitHub Pages workflow. `nix build .#website`. Fixed the dead links it found (see below). |
| `7a74d60`            | Owner decision: the old site's outline instead of a Starlight theme (plain Astro, `website/src/layouts/Shell.astro`, `website/src/styles/site.css`).                                                                                                                                                                                                     |
| `a76281a`            | Recorded examples: `src/docs/examples.ts` + `tests/scenarios/docs-examples.test.ts`.                                                                                                                                                                                                                                                                     |
| `113a07a`            | Owner decision: generated output is never committed; it's built by `npm run website:build`, CI, the Pages workflow and Nix. Argument placeholders as pills; light-mode command pills.                                                                                                                                                                    |
| `b47d608`, `2712ffa` | Help in Discord matches how it was asked (pinned first in `help.test.ts`, then changed).                                                                                                                                                                                                                                                                 |
| `3d68233`            | Deleted `src/DocsGen.ts`, the DG HTML renderers in `parseDiscordDG.ts` (−205 lines) and `docgen/`.                                                                                                                                                                                                                                                       |

### Website

- **Source of truth is the code.** Command pages come from each `globalCommand`'s `HelpData` (usage, description, permissions, examples) plus the matching registered slash command (its options and descriptions). Guide/overview pages come from the existing docs pages (DG markup converted to Markdown + a few HTML components). Also generated: the sidebar, `/help/slash-commands/` (every registered slash command), `/topgg.md`, and `bot-pages.json` (every page the bot can link to, for the link checker).
- **Slash first, with a toggle.** Every command reference contains both forms; slash is shown by default, `ip!` text on the toggle (remembered in `localStorage`, `?syntax=text` from `ip!help` links). Commands without a slash form are shown in text form and labelled **text command only** (that list is the Phase 8 porting backlog: open `/help/…` pages with the badge, or grep the build for `ip-badge`). Arguments are placeholder pills (dashed + "optional" for optional ones); in slash form, options are shown as Discord-style option chips (`count` + value).
- **Recorded examples.** `tests/scenarios/docs-examples.test.ts` runs each example in `src/docs/examples.ts` (setup, slash form and/or text form) against the real bot through the harness and records the real reply (content, embeds, buttons, ephemeral). The website shows them as Discord-style messages; slash/text examples follow the toggle. 8 commands have recorded examples so far (test, purge, set prefix ×2, fun, help, slowmode set, command add); other pages fall back to the hand-written `HelpData.examples`.
- **Design (owner decision):** the old layout: red server banner, `#` channel sidebar with a HELP category, channel top bar with "Add to your server", Discord colours, Whitney. Improvements: readable line length and type scale, normal page scrolling, command pages listed under their category like threads, breadcrumbs, a phone sidebar (hamburger, click-away, Escape), Pagefind search (button, Ctrl+K or `/`), optional light theme (toggle, remembered; default stays dark like the old site), skip link, focus styles.
- **Redirects** (`website/redirects.json` → Astro redirect pages): the Netlify rules (`/support`, `/invite`, `/invite_no_slash`, `/role-id`, `/lists`, …) plus the short URLs the bot's messages link to that didn't exist on the old site (`/emoji`, `/speedrun`, `/fun`, `/logging`, `/channel-arg`, `/role-arg`, `/number-arg`, `/emoji-arg`, `/word-arg`, `/words-arg`, `/minesweeper`, `/command-cannot-be-used-in-pms`, `/command-must-use-pms`). `/support/*` and `/invite/*` sub-paths redirect from the 404 page (`public/syntax.js`).
- Kept: `CNAME` (`interpunct.info`), `/.well-known/security.txt`, `/invalid-url` (panel editor links), favicons/manifest.

### Before / after

| before (Netlify, DocsGen)              | after                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------- |
| ![](p5-docs/before-desktop-fun.webp)   | ![](p5-docs/after-desktop-fun.webp)                                         |
| ![](p5-docs/before-desktop-purge.webp) | ![](p5-docs/after-desktop-purge.webp)                                       |
| ![](p5-docs/before-mobile-purge.webp)  | ![](p5-docs/after-mobile-purge.webp) ![](p5-docs/after-mobile-sidebar.webp) |
| (no light theme)                       | ![](p5-docs/after-light-slowmode.webp)                                      |

### Help in Discord

- `/help …` shows slash forms (`/purge count:<message count>`, `/help command:configuration`, examples as `/purge count:1`); `ip!help …` shows text forms with that server's prefix and links to the website with `?syntax=text`. Any docs text the bot sends through an interaction does the same (e.g. `/ticket setup` now suggests `/ticket logs_transcripts log_channel:#ticket-transcripts`).
- Permissions in words ("You need Manage Messages in the channel.") instead of `runner needs manage_messages_thischannel`, in Discord, on the site and in slash descriptions (`src/slashforms.ts`).
- Links to docs pages with spaces in their path (`/help/removed/channels spacing`) now use the site's slug (`docsURL()` in `NewRouter.ts`).

### Dead links found and fixed

The link checker scans the built site, every redirect, every page the bot can link to, and every `interpunct.info` URL and docs-path literal (`"/errors/…"`, `"/arg/…"`, `"/help/…"`) in the bot's source. It found:

- the 13 short URLs above (bot messages linked pages that never existed on the site) → redirects
- `/errors/perm` (every role-permission error said `- /errors/perm — Error :(` in Discord) → new page; the error messages now link it (deliberate test diffs in `quickrank.test.ts`, `buttons-panels.test.ts`)
- `/arg/message` → new page; `/help/fun/timer`, `/help/autodelete/add/textonly`, `{CmdSummary|timer}`, `{CmdSummary|command list}` → references removed or replaced
- known and allow-listed: `/help/postmsg` (unused `postmsg` shows a missing usage page) and the `/errors/ipscript/*` strings, which are database error codes, not links.

## How it was tested

- `npm test` (372 tests at the last push), `npm run lint` (0 warnings), `npm run knip`, `npm run typecheck`.
- `npm run website:build` (examples → pages → Astro + Pagefind → link checker): 248 pages, links OK.
- `nix build .#website` in this container, examples included (the harness runs inside the Nix sandbox), and `nix build .#interpunct` after removing `docgen/` from it. The npm dependency FODs were prefetched outside the sandbox (this container's TLS proxy; see p3-nix.md); on a normal machine `nix build` fetches them.
- Playwright against the built site: toggle switches and is remembered, `?syntax=text`, search returns results, theme toggle, `/support/abc` → Discord invite, phone sidebar open/close; screenshots above.
- `check-links.mjs --external` (not in CI): `https://discord.bots.gg/bots/433078185555656705` → 404, `https://top.gg/api/widget/433078185555656705.png` → 500, `https://pastebin.com/url` (a placeholder in the quotes page) → 404.

## Not done / left

- **DG markup → Markdown in the code, and deleting `parseDiscordDG.ts`/`parseDGv2.ts`.** The ~200 docs pages are still written in DG markup inside the command files (which other sessions were editing today). The site converts them at build time; the HTML renderers and `DocsGen.ts` are gone, the Discord/plain/Markdown renderers stay until the pages are rewritten. Natural to do command by command with the Phase 8 ports.
- **"Every command has a summary, argument descriptions and at least one example" CI check:** not added; it would fail for most text commands today. `src/docs/examples.ts` has 8; adding more is one entry each.
- **Recorded examples in `/help` in Discord** (the plan's "as short text in /help"): `/help` still shows the hand-written examples (in the right syntax).
- top.gg description: still generated from `/help` with `dgToMD` (`/topgg.md`); pasting it on top.gg is manual.
- The Whitney font files (Discord's font) are served as before; if you'd rather not, delete `website/public/font/` and the site falls back to "gg sans"/Noto Sans/Helvetica.

## Owner actions

1. **GitHub Pages:** this repo is private and owned by a user account, so Pages needs GitHub Pro (the site itself is public). `gh api repos/pfgithub/interpunctbot-modernization` says `has_pages: false`; the `/pages` endpoint isn't reachable from here. Then Settings → Pages → Source: **GitHub Actions**; run "Deploy interpunct.info" once by hand; pushes to `main` deploy (later changed: the site deploys together with the bot, from the Deploy workflow).
2. **Custom domain:** Settings → Pages → Custom domain `interpunct.info` (optionally verify the domain for the account).
3. **DNS** (from Netlify): apex `A` 185.199.108.153 / .109.153 / .110.153 / .111.153 and `AAAA` 2606:50c0:8000::153 / 8001 / 8002 / 8003; `www` `CNAME pfgithub.github.io.`; if the nameservers are Netlify DNS, move the zone first (keep MX/TXT).
4. **HTTPS:** Settings → Pages → Enforce HTTPS once the certificate is issued. Then delete the Netlify site.
5. External links: the bot's discord.bots.gg listing 404s and the top.gg widget image 500s (both on the home/about pages); remove or fix.

Steps 1–4 are also in `plans/deploy-runbook.md`, "Website".
