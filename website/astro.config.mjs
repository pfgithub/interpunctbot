// The interpunct.info website. Pages in src/content/generated are generated from the bot's
// code (npm run docs:gen in the repository root); the layout (src/layouts/Shell.astro) keeps the
// old site's Discord-like outline.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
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

/** Every .html file under `dir`. */
function htmlFiles(dir) {
	return readdirSync(dir, { recursive: true, encoding: "utf-8" })
		.filter((f) => f.endsWith(".html"))
		.map((f) => join(dir, f));
}

// Astro writes each redirect as a small page without <html lang>; give it the site's
const REDIRECT_PAGE = /^<!doctype html>(\s*<title>Redirecting to:)/i;
const redirectPagesLang = {
	name: "redirect-pages-lang",
	hooks: {
		"astro:build:done": ({ dir }) => {
			for (const file of htmlFiles(fileURLToPath(dir))) {
				const html = readFileSync(file, "utf-8");
				if (REDIRECT_PAGE.test(html))
					writeFileSync(
						file,
						html.replace(
							REDIRECT_PAGE,
							'<!doctype html><html lang="en">$1',
						),
					);
			}
		},
	},
};

export default defineConfig({
	site: "https://interpunct.info",
	trailingSlash: "ignore",
	redirects,
	integrations: [redirectPagesLang],
	markdown: { syntaxHighlight: false },
});
