// The bot's own emojis, kept in the repo and uploaded to its application (src/appEmojis.ts).
//
//   npm run emojis -- scan    list every custom emoji the code and config use in
//                             config/emojis/app-emojis.json (names already given stay)
//   npm run emojis -- fetch   download the pictures that config/emojis/images/ is missing,
//                             from Discord's CDN by the emoji's old id (no token needed)
//
// After `fetch`, commit the new pictures; the bot uploads them when it starts.

import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const manifestPath = path.join(root, "config/emojis/app-emojis.json");
const imagesDir = path.join(root, "config/emojis/images");

/** name → the emoji it replaces */
type Manifest = Record<string, { was: string; animated?: true }>;

const EMOJI = /<(a?):([A-Za-z0-9_~-]+):(\d{15,21})>/g;

// Scanned first, so the shared markers keep their own names (success, warning, error).
const FIRST = ["src/bot/framework/errors.ts"];
const SCAN = ["src", "config/emojis"];
const SKIP = new Set(["config/emojis/app-emojis.json"]);
/** ids that are text, not the bot's emojis: help's example of an emoji id */
const NOT_OURS = new Set(["443555771972845568"]);

function files(dir: string): string[] {
	const out: string[] = [];
	for (const ent of fs.readdirSync(path.join(root, dir), {
		withFileTypes: true,
	})) {
		const rel = path.join(dir, ent.name);
		if (ent.isDirectory()) out.push(...files(rel));
		else if (/\.(ts|json)$/.test(ent.name) && !SKIP.has(rel)) out.push(rel);
	}
	return out.sort();
}

/** A valid application emoji name (2 to 32 of A-Z a-z 0-9 _). */
function clean(name: string): string {
	const n = name
		.replace(/^papersoccer-/, "ps_")
		.replace(/[^A-Za-z0-9_]/g, "")
		.slice(0, 29);
	return n.length >= 2 ? n : "e_" + n;
}

type Found = { id: string; animated: boolean; name: string };

/** In a JSON file, an emoji that is a whole value is named after its key. */
function fromJson(value: unknown, key: string, out: Found[]): void {
	if (typeof value === "string") {
		const all = [...value.matchAll(EMOJI)];
		for (const m of all)
			out.push({
				id: m[3]!,
				animated: m[1] === "a",
				name: all.length === 1 && m[0] === value.trim() ? key : m[2]!,
			});
	} else if (Array.isArray(value))
		value.forEach((v) => fromJson(v, key, out));
	else if (value && typeof value === "object")
		for (const [k, v] of Object.entries(value)) fromJson(v, k, out);
}

function scan(): void {
	const found: Found[] = [];
	const order = [
		...FIRST,
		...SCAN.flatMap(files).filter((f) => !FIRST.includes(f)),
	];
	for (const file of order) {
		const text = fs.readFileSync(path.join(root, file), "utf-8");
		if (file.endsWith(".json")) fromJson(JSON.parse(text), "", found);
		else
			for (const m of text.matchAll(EMOJI))
				found.push({ id: m[3]!, animated: m[1] === "a", name: m[2]! });
	}

	const old: Manifest = fs.existsSync(manifestPath)
		? (JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as Manifest)
		: {};
	const nameOf = new Map(Object.entries(old).map(([n, e]) => [e.was, n]));
	const next: Manifest = {};
	const taken = new Set<string>();
	const add = (name: string, f: Found) => {
		taken.add(name.toLowerCase());
		next[name] = { was: f.id, ...(f.animated ? { animated: true } : {}) };
		nameOf.set(f.id, name);
	};
	// names given before stay, so the uploaded emojis keep theirs
	const seen = new Set<string>();
	for (const f of found) {
		if (seen.has(f.id) || NOT_OURS.has(f.id)) continue;
		seen.add(f.id);
		const kept = nameOf.get(f.id);
		if (kept && !taken.has(kept.toLowerCase())) add(kept, f);
	}
	for (const f of found) {
		if (
			NOT_OURS.has(f.id) ||
			Object.values(next).some((e) => e.was === f.id)
		)
			continue;
		const base = clean(f.name);
		let name = base;
		for (let i = 2; taken.has(name.toLowerCase()); i++)
			name = `${base}_${i}`;
		add(name, f);
	}
	const sorted = Object.fromEntries(
		Object.entries(next).sort(([a], [b]) => a.localeCompare(b)),
	);
	fs.writeFileSync(manifestPath, JSON.stringify(sorted, null, "\t") + "\n");
	const dropped = Object.keys(old).filter((n) => !(n in next));
	console.log(
		`${Object.keys(next).length} emojis in config/emojis/app-emojis.json` +
			(dropped.length ? `; no longer used: ${dropped.join(", ")}` : ""),
	);
}

async function fetchPictures(): Promise<void> {
	const manifest = JSON.parse(
		fs.readFileSync(manifestPath, "utf-8"),
	) as Manifest;
	fs.mkdirSync(imagesDir, { recursive: true });
	let got = 0;
	const failed: string[] = [];
	for (const [name, e] of Object.entries(manifest)) {
		const file = path.join(
			imagesDir,
			`${name}.${e.animated ? "gif" : "png"}`,
		);
		if (fs.existsSync(file)) continue;
		const url = `https://cdn.discordapp.com/emojis/${e.was}.${e.animated ? "gif" : "png"}?quality=lossless`;
		const res = await fetch(url);
		if (!res.ok) {
			failed.push(`${name} (${e.was}): HTTP ${res.status}`);
			continue;
		}
		fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
		got++;
	}
	console.log(`downloaded ${got} pictures into config/emojis/images`);
	if (failed.length) {
		console.log(
			`couldn't download ${failed.length}:\n  ${failed.join("\n  ")}`,
		);
		process.exitCode = 1;
	}
}

const cmd = process.argv[2];
if (cmd === "scan") scan();
else if (cmd === "fetch") await fetchPictures();
else {
	console.log("usage: npm run emojis -- scan | fetch");
	process.exitCode = 1;
}
