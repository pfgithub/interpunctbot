// The interpunct.info website. Pages in src/content/generated are generated from the bot's
// code (npm run docs:gen in the repository root); the layout (src/layouts/Shell.astro) keeps the
// old site's Discord-like outline.
import { readFileSync } from "node:fs";
import { defineConfig } from "astro/config";

const redirectTable = JSON.parse(
	readFileSync(new URL("./redirects.json", import.meta.url), "utf-8"),
);
const redirects = Object.fromEntries(
	Object.entries(redirectTable).filter(
		// "/path/*" rules are the 404 page's (src/pages/404.astro)
		([k]) => k.startsWith("/") && !k.startsWith("//") && !k.endsWith("/*"),
	),
);

export default defineConfig({
	site: "https://interpunct.info",
	trailingSlash: "ignore",
	redirects,
	markdown: { syntaxHighlight: false },
});
