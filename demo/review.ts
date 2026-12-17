// `npm run strings:review`: the string review (plans/string-review.md). Serves a page that
// lists every entry of the bot's catalogs (scripts/strings/catalog.mts), its code to edit,
// shown in the messages, forms and command lists the tests made the bot send with it
// (npm run strings:record), each entry in them made again with the code as it is written
// (scripts/strings/evaluate.mts). Saving checks the code's types and writes it into its
// strings file; approving adds it to strings/approved.txt. Local only: it listens on
// 127.0.0.1.

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type Entry, readCatalog } from "../scripts/strings/catalog.mts";
import { Checker } from "../scripts/strings/check.mts";
import { readRecorded, type Recorded } from "../scripts/strings/contexts.mts";
import { Evaluator } from "../scripts/strings/evaluate.mts";
import { approve, readLedger, status } from "../scripts/strings/ledger.mts";
import {
	dedent,
	formatFile,
	reindent,
	rewrite,
} from "../scripts/strings/rewrite.mts";
import type {
	RenderRequest,
	RenderResponse,
	ReviewState,
	ReviewString,
	SaveRequest,
	SaveResponse,
} from "./review-api.ts";
import { serveStatic } from "./static.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** A key's area: `autodelete` for `autodelete.rule.sentence` and `autodelete@sentenceRest`. */
function groupOf(key: string): string {
	return /^[^.@]+/.exec(key)?.[0] ?? key;
}

/**
 * For each function or value beside a catalog (`area@name`), the entries of its area
 * whose code uses it, through the others it is used by.
 */
function usersOf(catalog: readonly Entry[]): Map<string, string[]> {
	const out = new Map<string, string[]>();
	for (const h of catalog) {
		if (!h.key.includes("@")) continue;
		const area = groupOf(h.key);
		const users = new Set<string>();
		const names = [h.key.slice(area.length + 1)];
		const seen = new Set(names);
		while (names.length) {
			const name = names.pop()!;
			const used = new RegExp(`\\b${name}\\b`);
			for (const e of catalog)
				if (groupOf(e.key) === area && e !== h && used.test(e.source)) {
					const at = e.key.indexOf("@");
					if (at < 0) users.add(e.key);
					else if (!seen.has(e.key.slice(at + 1))) {
						seen.add(e.key.slice(at + 1));
						names.push(e.key.slice(at + 1));
					}
				}
		}
		out.set(h.key, [...users]);
	}
	return out;
}

export class Review {
	private catalog: Entry[] = [];
	/** the catalog with the entries that have no text (Entry.code) */
	private all: Entry[] = [];
	private recorded: Recorded | undefined;
	private evaluator: Evaluator;
	private checker: Checker | undefined;
	constructor(private readonly root = REPO) {
		this.recorded = readRecorded(root);
		this.evaluator = new Evaluator(root);
		this.reload();
	}

	private reload(): void {
		this.all = readCatalog({ root: this.root, code: true });
		this.catalog = this.all.filter((e) => !e.code);
	}

	private read(file: string): string {
		return fs.readFileSync(path.join(this.root, file), "utf8");
	}

	state(): ReviewState {
		this.reload();
		const { pending } = status(this.catalog, readLedger(this.root));
		const waiting = new Map(pending.map((p) => [p.key, p]));
		const users = usersOf(this.all);
		const contextsOf = (key: string): number[] => {
			const byKey = this.recorded?.byKey;
			if (!byKey) return [];
			const keys = users.get(key) ?? [key];
			return [...new Set(keys.flatMap((k) => byKey.get(k) ?? []))].sort(
				(a, b) => a - b,
			);
		};
		const strings = this.catalog.map((e): ReviewString => {
			const p = waiting.get(e.key);
			return {
				key: e.key,
				source: dedent(this.read(e.location.file), e).code,
				status: p ? "waiting" : "approved",
				...(p?.was !== undefined ? { was: p.was } : {}),
				...(e.note ? { note: e.note } : {}),
				group: groupOf(e.key),
				place: { file: e.location.file, line: e.location.line },
				...(users.has(e.key) ? { usedBy: users.get(e.key) } : {}),
				contexts: contextsOf(e.key),
			};
		});
		return {
			strings,
			contexts: this.recorded?.contexts ?? [],
			...(this.recorded ? { recordedAt: this.recorded.at } : {}),
		};
	}

	/** Entry `key`'s file's code with `source` (as the page edits it) in its place. */
	private edited(
		key: string,
		source: string,
	): { entry: Entry; code: string; file: string } {
		const entry = this.catalog.find((e) => e.key === key);
		if (!entry)
			throw new Error("that string isn't in the catalogs anymore");
		const text = this.read(entry.location.file);
		const { start, end } = entry.location;
		const code = reindent(source, dedent(text, entry).indent);
		return {
			entry,
			code: text.slice(0, start) + code + text.slice(end),
			file: entry.location.file,
		};
	}

	/** The trees of contexts `contexts` with the code now, and `edit` written in. */
	render({ contexts, edit }: RenderRequest): RenderResponse {
		const problems: string[] = [];
		const files = new Map<string, string>();
		for (const e of this.catalog)
			if (!files.has(groupOf(e.key)))
				files.set(groupOf(e.key), e.location.file);
		let changed: { file: string; code: string } | undefined;
		if (edit) {
			try {
				changed = this.edited(edit.key, edit.source);
			} catch (e) {
				problems.push(e instanceof Error ? e.message : String(e));
			}
		}
		const catalogs = new Map<string, unknown>();
		const failed = new Set<string>();
		const catalogOf = (area: string): unknown => {
			if (catalogs.has(area)) return catalogs.get(area);
			const file = files.get(area);
			if (!file || failed.has(area)) throw new Error("its area is gone");
			try {
				const code =
					changed?.file === file ? changed.code : this.read(file);
				const c = this.evaluator.catalog(area, file, code);
				catalogs.set(area, c);
				return c;
			} catch (e) {
				failed.add(area);
				problems.push(
					`${file}: ${e instanceof Error ? e.message : String(e)}`,
				);
				throw new Error("its strings file doesn't run", { cause: e });
			}
		};
		const trees = contexts.map((i) =>
			(this.recorded?.contexts[i]?.trees ?? []).map((t) => {
				const r = this.evaluator.rebuild(t.tree, catalogOf);
				problems.push(...r.problems);
				return { path: t.path, tree: r.tree };
			}),
		);
		return { trees, problems: [...new Set(problems)] };
	}

	/** What keeps entry `key` from being saved as `source`: its type errors. */
	check(key: string, source: string): string[] {
		this.reload();
		const entry = this.catalog.find((e) => e.key === key);
		if (!entry) return ["that string isn't in the catalogs anymore"];
		const { start, end, file } = entry.location;
		const code = reindent(source, dedent(this.read(file), entry).indent);
		this.checker ??= new Checker(this.root);
		return this.checker.check(file, start, end, code);
	}

	/** Write `source` in place of entry `key`'s code, and approve it if asked. */
	async save({
		key,
		source,
		approve: andApprove,
	}: SaveRequest): Promise<string> {
		// the code may have changed since (an agent, git, an editor): read its places now
		this.reload();
		const entry = this.catalog.find((e) => e.key === key);
		if (!entry)
			throw new Error("that string isn't in the catalogs anymore");
		const now = dedent(this.read(entry.location.file), entry);
		if (source !== now.code) {
			const problems = this.check(key, source);
			if (problems.length) throw new Error(problems.join("\n"));
			const file = rewrite(
				this.root,
				entry,
				reindent(source, now.indent),
			);
			await formatFile(this.root, file);
		}
		if (andApprove) this.approve([key]);
		return key;
	}

	approve(keys: string[]): void {
		this.reload();
		approve(this.root, this.catalog, keys);
	}
}

async function body(req: http.IncomingMessage): Promise<unknown> {
	let s = "";
	for await (const chunk of req) s += String(chunk);
	return JSON.parse(s) as unknown;
}

function json(res: http.ServerResponse, code: number, v: unknown): void {
	res.writeHead(code, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store",
	}).end(JSON.stringify(v));
}

/** Serve the review page and its API on `port`. */
export function serveReview(review: Review, port: number): http.Server {
	const server = http.createServer((req, res) => {
		const url = new URL(req.url ?? "/", "http://localhost");
		const handle = async (): Promise<void> => {
			if (req.method === "GET" && url.pathname === "/api/state")
				return json(res, 200, review.state());
			if (req.method === "POST" && url.pathname === "/api/render")
				return json(
					res,
					200,
					review.render((await body(req)) as RenderRequest),
				);
			if (req.method === "POST" && url.pathname === "/api/check") {
				const r = (await body(req)) as { key: string; source: string };
				return json(res, 200, {
					problems: review.check(r.key, r.source),
				});
			}
			if (req.method === "POST" && url.pathname === "/api/save") {
				const r = (await body(req)) as SaveRequest;
				let out: SaveResponse;
				try {
					out = { key: await review.save(r) };
				} catch (e) {
					out = { error: e instanceof Error ? e.message : String(e) };
				}
				return json(res, 200, out);
			}
			if (req.method === "POST" && url.pathname === "/api/approve") {
				const { keys } = (await body(req)) as { keys: string[] };
				review.approve(keys);
				return json(res, 200, {});
			}
			if (url.pathname === "/") req.url = "/review";
			serveStatic(req, res);
		};
		handle().catch((e: unknown) => {
			if (!res.headersSent) json(res, 500, { error: String(e) });
		});
	});
	server.listen(port, "127.0.0.1");
	return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const { values: args } = parseArgs({
		options: {
			port: { type: "string", default: "4323" },
			help: { type: "boolean", short: "h" },
		},
	});
	if (args.help) {
		console.log(`npm run strings:review -- [--port <port>]

Every user-facing string of the bot, each in what the tests made the bot send with it,
to edit and approve. Run npm run strings:record first to record what the tests send.
Default port 4323.`);
		process.exit(0);
	}
	const review = new Review();
	const port = Number(args.port);
	serveReview(review, port);
	const st = review.state();
	if (st.recordedAt === undefined)
		console.log(
			"No recording yet: run npm run strings:record to see the strings where they show.",
		);
	console.log(`String review: http://127.0.0.1:${port}/`);
}
