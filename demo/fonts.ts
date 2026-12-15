// `npm run demo -- --fonts <saved page.html>` (main.ts): copies Discord's fonts (gg sans, gg mono) out
// of a Discord page you saved yourself (e.g. with the SingleFile browser extension, which
// embeds them) into demo/fonts/, which git ignores. The demo uses them when they are there
// and falls back to Arial otherwise. The fonts aren't openly licensed, so they are never
// committed or downloaded by the demo.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "fonts");
const FAMILIES = new Set(["gg sans", "gg mono"]);

/** Copies the fonts embedded in `file`; false (with the reason printed) when there are none. */
export function copyFonts(file: string): boolean {
	const html = fs.readFileSync(file, "utf8");

	const faces: string[] = [];
	for (const [, block] of html.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
		const prop = (name: string) =>
			new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`)
				.exec(block!)?.[1]
				?.trim();
		const family = prop("font-family")?.replace(/^["']|["']$/g, "");
		const data =
			/url\(["']?data:font\/woff2;base64,([A-Za-z0-9+/=]+)["']?\)/.exec(
				block!,
			)?.[1];
		if (!family || !FAMILIES.has(family) || !data) continue;
		const weight = prop("font-weight") ?? "400";
		const style = prop("font-style") ?? "normal";
		if (!/^\d{3}$/.test(weight) || !/^(normal|italic)$/.test(style))
			continue;
		const name = `${family.replace(" ", "-")}-${weight}-${style}.woff2`;
		fs.mkdirSync(OUT, { recursive: true });
		fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
		faces.push(
			`@font-face {\n\tfont-family: "${family}";\n\tfont-weight: ${weight};\n\tfont-style: ${style};\n\tsrc: url("/fonts/${name}") format("woff2");\n}\n`,
		);
	}
	if (!faces.length) {
		console.error(
			"no embedded gg sans or gg mono fonts in that page: save it with SingleFile",
		);
		return false;
	}
	fs.writeFileSync(path.join(OUT, "fonts.css"), faces.join("\n"));
	console.log(`wrote ${faces.length} fonts to ${OUT}; restart npm run demo`);
	return true;
}
