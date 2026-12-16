// Pins what the docs markup renders to, byte for byte: every docs page as Discord help
// (text and slash), Markdown, plain text and slash descriptions, and every file of the
// generated website (`--gen-docs`). The snapshot holds a hash of each, so any change to
// the renderers' output shows here; the test prints the outputs that changed.

import { botFlags } from "../../sim/node-flags";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.join(__dirname, "..", "..");
const hash = (s: string | Buffer) =>
	crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);

function filesUnder(dir: string): string[] {
	return fs
		.readdirSync(dir, { withFileTypes: true, recursive: true })
		.filter((e) => e.isFile())
		.map((e) => path.relative(dir, path.join(e.parentPath, e.name)))
		.sort();
}

describe("docs output", () => {
	it("renders every page and the website as before", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-render-"));
		try {
			fs.writeFileSync(
				path.join(dir, "config.json"),
				JSON.stringify({
					owners: [],
					syncSlashCommands: true,
					listings: {},
					testing: { users: [] },
				}),
			);
			const renders = path.join(dir, "renders.json");
			const site = path.join(dir, "website");
			const res = spawnSync(
				process.execPath,
				[
					...botFlags(false),
					"-r",
					path.join(ROOT, "sim", "start-bot", "no-network.cjs"),
					"-r",
					path.join(
						ROOT,
						"tests",
						"harness",
						"gen-docs",
						"renders-preload.cjs",
					),
					path.join(ROOT, "built", "src", "bot", "main.js"),
					"--gen-docs",
					site,
				],
				{
					cwd: ROOT,
					env: {
						...process.env,
						NODE_ENV: "test",
						INTERPUNCT_CONFIG_DIR: dir,
						RENDERS_OUT: renders,
					},
					encoding: "utf-8",
					timeout: 60_000,
				},
			);
			expect(res.status, res.stdout + res.stderr).toBe(0);
			const pages = JSON.parse(fs.readFileSync(renders, "utf-8")) as {
				[path: string]: {
					[part: string]: { [renderer: string]: string };
				};
			};
			const hashes: { [key: string]: string } = {};
			const outputs: { [key: string]: string } = {};
			for (const [docsPath, parts] of Object.entries(pages).sort())
				for (const [part, renderers] of Object.entries(parts))
					for (const [renderer, text] of Object.entries(renderers)) {
						const key = `${docsPath} ${part} ${renderer}`;
						hashes[key] = hash(text);
						outputs[key] = text;
					}
			for (const file of filesUnder(site)) {
				const content = fs.readFileSync(path.join(site, file), "utf-8");
				hashes["website " + file] = hash(content);
				outputs["website " + file] = content;
			}
			const snapshotFile = path.join(
				__dirname,
				"__snapshots__",
				"docs-output.json",
			);
			const before = fs.existsSync(snapshotFile)
				? (JSON.parse(fs.readFileSync(snapshotFile, "utf-8")) as {
						[key: string]: string;
					})
				: {};
			const previous = new Map(Object.entries(before));
			const now = new Map(Object.entries(hashes));
			const text = new Map(Object.entries(outputs));
			const changed = [...now].filter(
				([k, h]) => previous.has(k) && previous.get(k) !== h,
			);
			for (const [k] of changed.slice(0, 5))
				console.log(`--- ${k} now renders as:\n${text.get(k)}`);
			return expect(
				JSON.stringify(hashes, null, "\t") + "\n",
			).toMatchFileSnapshot(snapshotFile);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
