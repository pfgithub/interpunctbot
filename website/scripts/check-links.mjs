// Link checker for the built site (website/dist) and every interpunct.info URL the bot sends.
//   node scripts/check-links.mjs dist            internal links only (CI)
//   node scripts/check-links.mjs dist --external  also request every external link (slow, flaky)
// Fails (exit 1) on any link to a page that doesn't exist.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.resolve(process.argv[2] ?? path.join(here, "../dist"));
const external = process.argv.includes("--external");
const repo = path.resolve(here, "../..");

const problems = [];
const externalLinks = new Map();

function walk(dir) {
	return readdirSync(dir).flatMap((f) => {
		const p = path.join(dir, f);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
}

/** Does /some/path (no query or hash) exist in the built site, the way GitHub Pages serves it? */
function exists(urlPath) {
	let p = decodeURI(urlPath.split(/[?#]/)[0]);
	if (!p.startsWith("/")) return false;
	const f = path.join(site, p);
	if (!f.startsWith(site)) return false;
	if (p.endsWith("/")) return existsSync(path.join(f, "index.html"));
	return (
		(existsSync(f) && statSync(f).isFile()) ||
		existsSync(f + ".html") ||
		existsSync(path.join(f, "index.html"))
	);
}

// Hidden pages (removed-command notices, owner and debug commands): help in Discord shows
// them without a link, so nothing may link to them. Their old URLs redirect elsewhere (2.),
// so a link to one would resolve: refuse it here instead.
const hiddenPages = JSON.parse(
	readFileSync(
		path.join(here, "../src/generated/hidden-pages.json"),
		"utf-8",
	),
);
const hidden = new Set(hiddenPages);

function check(link, from) {
	if (/^(mailto:|data:|javascript:|#)/.test(link)) return;
	const abs =
		link.replace(/^https?:\/\/(www\.)?interpunct\.info(?=\/|$)/, "") || "/";
	if (/^[a-z]+:/i.test(abs) || abs.startsWith("//")) {
		if (!externalLinks.has(abs)) externalLinks.set(abs, from);
		return;
	}
	if (!abs.startsWith("/")) return; // relative links: the generator and layout don't produce them
	const p = decodeURI(abs.split(/[?#]/)[0]).replace(/\/?$/, "/");
	if (hidden.has(p)) problems.push(`${from}: link to hidden page ${link}`);
	else if (!exists(abs)) problems.push(`${from}: broken link ${link}`);
}

// 1. every link and resource in the built site
const files = walk(site).filter((f) => f.endsWith(".html"));
if (files.length < 50)
	problems.push(`only ${files.length} pages in ${site}; was the site built?`);
for (const file of files) {
	const html = readFileSync(file, "utf-8");
	const rel = "/" + path.relative(site, file);
	// redirect pages point elsewhere on purpose (checked in 2.)
	if (/<meta http-equiv="refresh"/.test(html)) continue;
	// (404.html's canonical URL is /404/, which GitHub Pages never serves directly)
	const checked =
		rel === "/404.html"
			? html.replace(/<link rel="canonical"[^>]*>/, "")
			: html;
	for (const m of checked.matchAll(/\s(?:href|src)="([^"]+)"/g))
		check(m[1].replace(/&amp;/g, "&"), rel);
}

// 2. redirects
const redirects = JSON.parse(
	readFileSync(path.join(here, "../redirects.json"), "utf-8"),
);
for (const [from, to] of Object.entries(redirects)) {
	if (from.startsWith("//")) continue;
	// "/path/*": done by the 404 page, nothing is generated for it
	if (!from.endsWith("/*") && !exists(from + "/"))
		problems.push(`redirect ${from} was not generated`);
	check(to, "redirects.json " + from);
}
// every hidden page redirects to a public one: links to hidden pages are out there (in
// bot replies already sent in Discord) and must land somewhere
for (const p of hiddenPages)
	if (!Object.hasOwn(redirects, p.replace(/\/$/, "")))
		problems.push(
			`hidden page ${p} has no redirect in redirects.json (point it at the nearest public page)`,
		);

// 3. every docs page the bot can link to ("Full Help" links, error docs)
const botPages = JSON.parse(
	readFileSync(path.join(here, "../src/generated/bot-pages.json"), "utf-8"),
);
for (const p of botPages) check(p, "bot-pages.json");

// 4. interpunct.info URLs and docs paths written in the bot's source
const stripComments = (s) =>
	s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const sources = walk(path.join(repo, "src")).filter((f) => /\.ts$/.test(f));
const pages = new Set([...botPages, ...hiddenPages]);
for (const file of sources) {
	const src = stripComments(readFileSync(file, "utf-8"));
	const rel = path.relative(repo, file);
	for (const m of src.matchAll(
		// a template literal's ${…} ends the checked part: the page above it must exist
		/https?:\/\/interpunct\.info(\/[^\s"'`<>)\\{}|$]*)?(?=["'`<>)\s\\{}|$])/g,
	)) {
		const after = src.slice(
			m.index + m[0].length,
			m.index + m[0].length + 6,
		);
		if (/^["'`]\s*\+/.test(after)) continue; // "https://interpunct.info" + docsPage.path: covered by 3.
		check(m[0], rel);
	}
	// string literals that are docs paths (docsError(ctx, "/errors/..."), mainPath: ...)
	for (const m of src.matchAll(
		/["'`](\/(?:help|errors|arg)(?:\/[a-z0-9_-]+)*)["'`]/g,
	)) {
		if (!pages.has(m[1].replace(/ /g, "-") + "/"))
			problems.push(`${rel}: docs path ${m[1]} has no page`);
	}
}

// 5. external links (optional)
if (external) {
	for (const [url, from] of externalLinks) {
		if (!/^https?:/.test(url)) continue;
		try {
			const r = await fetch(url, {
				method: "GET",
				redirect: "follow",
				signal: AbortSignal.timeout(15000),
			});
			if (r.status >= 400 && r.status !== 403 && r.status !== 429)
				problems.push(`${from}: ${url} → HTTP ${r.status}`);
		} catch (e) {
			problems.push(
				`${from}: ${url} → ${e instanceof Error ? e.message : String(e)}`,
			);
		}
	}
}

if (problems.length) {
	console.error(problems.join("\n"));
	console.error(`\n${problems.length} broken link(s)`);
	process.exit(1);
}
console.log(
	`links OK: ${files.length} pages, ${externalLinks.size} external links${external ? " checked" : " (not requested; pass --external)"}`,
);
