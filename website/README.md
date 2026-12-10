# interpunct.info

Astro site in the old interpunct.info outline (Discord-like server sidebar and channel top bar,
`src/layouts/Shell.astro`, `src/styles/site.css`), with Pagefind search, deployed to GitHub Pages by `.github/workflows/pages.yml`.

- `src/content/generated/`, `src/generated/`: **generated at build time** from the bot's code
  (`npm run docs:gen` and `npm run docs:examples` in the repository root; `src/docs/sitegen.ts`,
  `tests/scenarios/docs-examples.test.ts`). Gitignored: never commit them. To change a page, edit
  the command definitions and docs pages in `src/` (examples: `src/docs/examples.ts`).
- `src/content/pages/`: hand-written prose pages (Markdown with `title`, `description`, `path`).
- `src/pages/topgg.md.ts`: the top.gg description at `/topgg.md`.
- `redirects.json`: short URLs (`/support`, `/invite`, old arg pages) → targets.
- `public/syntax.js`: the slash / `ip!` text syntax toggle (`?syntax=text`, remembered in the browser).
- `scripts/check-links.mjs`: link checker over `dist/`, the redirects and the bot's source.

```
npm run website:build                               # repository root: the full build → website/dist
npm run docs:gen && npm --prefix website run dev    # live preview at localhost:4321 (search needs a build)
```
