// `npm run strings:review`: the string review (plans/string-review.md). Serves a page that
// lists every user-facing string of the bot (scripts/strings/extract.mts), each shown in
// the messages, forms and command lists the tests made the bot send with it
// (npm run strings:record), to edit and approve. Saving writes the new text into the code;
// approving adds it to strings/approved.txt. Local only: it listens on 127.0.0.1.

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readRecorded, type Recorded } from "../scripts/strings/contexts.mts";
import { type Entry, entryId, extract } from "../scripts/strings/extract.mts";
import { placesOf } from "../scripts/strings/marked-build.mts";
import {
	approve,
	readLedger,
	similarity,
	status,
} from "../scripts/strings/ledger.mts";
import { formatFiles, rewrite } from "../scripts/strings/rewrite.mts";
import type {
	ReviewState,
	ReviewString,
	SaveRequest,
	SaveResponse,
	SourceSnippet,
} from "./review-api.ts";
import { serveStatic } from "./static.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The feature or folder a file is in. */
function groupOf(file: string): string {
	const feature = /^src\/bot\/features\/([^/]+)\//.exec(file)?.[1];
	if (feature) return feature;
	return path.dirname(file).replace(/^src\//, "");
}

export class Review {
	private catalog: Entry[] = [];
	private recorded: Recorded | undefined;
	/** a string saved with a new text → the recorded string it was (its id then) */
	private savedFrom = new Map<string, string>();

	constructor(private readonly root = REPO) {
		this.recorded = readRecorded(root);
		this.reload();
	}

	private reload(): void {
		this.catalog = extract({ root: this.root });
	}

	private static files = new WeakMap<Entry[], Map<string, Entry[]>>();

	/** Each file's strings by place, in the order they are in it. */
	private static byFile(catalog: Entry[]): Map<string, Entry[]> {
		const had = Review.files.get(catalog);
		if (had) return had;
		const out = new Map<string, { e: Entry; start: number }[]>();
		for (const e of catalog)
			for (const l of e.locations)
				out.set(l.file, [
					...(out.get(l.file) ?? []),
					{ e, start: l.start },
				]);
		const files = new Map(
			[...out].map(([f, list]) => [
				f,
				list.sort((a, b) => a.start - b.start).map((x) => x.e),
			]),
		);
		Review.files.set(catalog, files);
		return files;
	}

	/**
	 * The recorded string `e` is, if the tests recorded it: the same text; what it was saved
	 * from here; the string in the same place of its file, if the file has as many strings
	 * as then; else the most alike recorded string of the file that's gone now.
	 */
	private recordedOf(e: Entry): Entry | undefined {
		const rec = this.recorded;
		if (!rec) return undefined;
		const byId = new Map(rec.catalog.map((r) => [r.id, r]));
		const same = byId.get(this.savedFrom.get(e.id) ?? e.id);
		if (same) return same;
		const first = e.locations[0];
		if (first) {
			const now = Review.byFile(this.catalog).get(first.file) ?? [];
			const then = Review.byFile(rec.catalog).get(first.file) ?? [];
			const k = now.indexOf(e);
			if (now.length === then.length && k >= 0) return then[k];
		}
		const current = new Set(this.catalog.map((c) => c.id));
		const files = new Set(e.locations.map((l) => l.file));
		let best: { r: Entry; score: number } | undefined;
		for (const r of rec.catalog) {
			if (
				current.has(r.id) ||
				!r.locations.some((l) => files.has(l.file))
			)
				continue;
			const score = similarity(e.text, r.text);
			if (score >= 0.4 && (!best || score > best.score))
				best = { r, score };
		}
		return best?.r;
	}

	state(): ReviewState {
		const { pending } = status(this.catalog, readLedger(this.root));
		const waiting = new Map(pending.map((p) => [p.id, p]));
		const recordedPlaces = this.recorded
			? placesOf(this.recorded.catalog)
			: [];
		const markStrings: (string | null)[] = recordedPlaces.map(() => null);
		const strings = this.catalog.map((e): ReviewString => {
			const p = waiting.get(e.id);
			const r = this.recordedOf(e);
			const marks: number[] = [];
			if (r)
				recordedPlaces.forEach((place, i) => {
					if (place.id === r.id) {
						marks.push(i);
						markStrings[i] = e.id;
					}
				});
			return {
				id: e.id,
				text: e.text,
				status: p ? "waiting" : "approved",
				...(p?.was !== undefined ? { was: p.was } : {}),
				group: groupOf(e.locations[0]?.file ?? ""),
				places: e.locations.map((l) => ({
					file: l.file,
					line: l.line,
					where: l.where,
				})),
				...(r && r.text !== e.text ? { recordedAs: r.text } : {}),
				marks,
				contexts: r ? (this.recorded?.byString.get(r.id) ?? []) : [],
			};
		});
		return {
			strings,
			contexts: this.recorded?.contexts ?? [],
			markStrings,
			...(this.recorded ? { recordedAt: this.recorded.at } : {}),
		};
	}

	/** The lines around each place of string `id`. */
	source(id: string): SourceSnippet[] {
		const e = this.catalog.find((c) => c.id === id);
		if (!e) return [];
		return e.locations.map((l) => {
			const lines = fs
				.readFileSync(path.join(this.root, l.file), "utf8")
				.split("\n");
			const from = Math.max(1, l.line - 4);
			return {
				file: l.file,
				line: l.line,
				from,
				lines: lines.slice(from - 1, l.line + 5),
			};
		});
	}

	/** Write `text` in place of string `id` in the code, and approve it if asked. */
	async save({
		id,
		text,
		approve: andApprove,
	}: SaveRequest): Promise<string> {
		// the code may have changed since (an agent, git, an editor): read its places now
		this.reload();
		const entry = this.catalog.find((e) => e.id === id);
		if (!entry) throw new Error("that string isn't in the code anymore");
		if (text !== entry.text) {
			const recordedId = this.recordedOf(entry)?.id;
			const files = rewrite(this.root, entry, text);
			await formatFiles(this.root, files);
			this.reload();
			const newId = entryId(text);
			if (recordedId) this.savedFrom.set(newId, recordedId);
			id = newId;
		}
		if (andApprove) this.approve([id]);
		return id;
	}

	approve(ids: string[]): void {
		this.reload();
		approve(this.root, this.catalog, ids);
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
			if (req.method === "GET" && url.pathname === "/api/source")
				return json(
					res,
					200,
					review.source(url.searchParams.get("id") ?? ""),
				);
			if (req.method === "POST" && url.pathname === "/api/save") {
				const r = (await body(req)) as SaveRequest;
				let out: SaveResponse;
				try {
					out = { id: await review.save(r) };
				} catch (e) {
					out = { error: e instanceof Error ? e.message : String(e) };
				}
				return json(res, 200, out);
			}
			if (req.method === "POST" && url.pathname === "/api/approve") {
				const { ids } = (await body(req)) as { ids: string[] };
				review.approve(ids);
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
