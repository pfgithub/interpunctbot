// Where each string shows, for the string review: the messages, forms, autocomplete
// choices and slash commands the bot sent while the scenario tests ran
// (`npm run strings:record`, sim/fake-discord/record.ts), each kept once, with the trees
// of its texts (src/transport/text-trees.ts), which have each catalog text under its key
// (an `entry` node) with what its function was given.

import fs from "node:fs";
import path from "node:path";
import type { Sent } from "../../sim/fake-discord/record.ts";
import {
	childrenOf,
	parseCalls,
	type TextNode,
} from "../../src/bot/framework/text-tree.ts";

export const RECORD_DIR = "built/strings-recorded";

type Names = Record<string, { kind: string; name: string }>;

/** A text's tree at its place in what the page draws: `["content"]`, `["components", 0, …]`. */
export type PlacedTree = { path: (string | number)[]; tree: TextNode };

/**
 * Something the bot sent, as the review page draws it, with its texts' trees. `example`:
 * made up by the review for a string no test sent (examples.mts), not recorded.
 */
export type Context = {
	label: string;
	names: Names;
	trees: PlacedTree[];
	example?: true;
} & (
	| {
			kind: "message";
			message: {
				content: string;
				embeds: unknown[];
				components: unknown[];
				flags: number;
				attachments: unknown[];
				poll?: unknown;
			};
	  }
	| { kind: "modal"; modal: { title: string; components: unknown[] } }
	| { kind: "choices"; choices: { name: string }[] }
	| {
			kind: "command";
			command: { name: string; description: string; options: unknown[] };
	  }
	/** the bot's status in the member list ("Watching …") */
	| { kind: "presence"; presence: { name: string } }
	/** an entry of the server's audit log, with the reason the bot gave */
	| { kind: "audit"; audit: { reason: string } }
	/** a channel in the channel list (its category and name) and its header (its topic) */
	| {
			kind: "channel";
			channel: { name: string; topic: string; category: string };
	  }
	/** a page of the website (Markdown) */
	| { kind: "website"; page: { body: string } }
);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
	typeof v === "object" && v != null && !Array.isArray(v);

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** A sent message's parts the page draws (an edit sends only what changes). */
function messageOf(m: Obj): Extract<Context, { kind: "message" }>["message"] {
	return {
		content: typeof m.content === "string" ? m.content : "",
		embeds: Array.isArray(m.embeds) ? m.embeds : [],
		components: Array.isArray(m.components) ? m.components : [],
		flags: typeof m.flags === "number" ? m.flags : 0,
		attachments: Array.isArray(m.attachments) ? m.attachments : [],
		...(m.poll ? { poll: m.poll } : {}),
	};
}

/** The trees under `prefix`, with their paths from there. */
function under(trees: readonly PlacedTree[], prefix: (string | number)[]) {
	return trees
		.filter((t) => prefix.every((p, i) => t.path[i] === p))
		.map((t) => ({ ...t, path: t.path.slice(prefix.length) }));
}

/**
 * What a recorded send shows, or undefined (a deferral, a deletion). `layers`: the trees
 * of what it sent, and for a message those of each send and edit of it before, with the
 * fields each sent; `index`: its place in a bulk command registration.
 */
export function contextOf(
	s: Sent,
	layers: { trees: PlacedTree[]; keys: string[] }[] = [],
	index?: number,
): Context | undefined {
	const sent = layers.at(-1)?.trees ?? [];
	const base = { label: s.label, names: s.names };
	const body = isObj(s.body) ? s.body : {};
	if (s.route.includes("/commands"))
		return {
			...base,
			trees: index === undefined ? sent : under(sent, [index]),
			kind: "command",
			command: {
				name: str(body.name),
				description: str(body.description),
				options: Array.isArray(body.options) ? body.options : [],
			},
		};
	if (s.route.endsWith("/callback")) {
		const data = isObj(body.data) ? body.data : {};
		const trees = under(sent, ["data"]);
		switch (body.type) {
			case 4: // a message
			case 7: // the message the component was on, updated
				return {
					...base,
					trees,
					kind: "message",
					message: messageOf(data),
				};
			case 8: // autocomplete
				return {
					...base,
					trees: under(sent, ["data", "choices"]),
					kind: "choices",
					choices: Array.isArray(data.choices)
						? (data.choices as { name: string }[])
						: [],
				};
			case 9: // a modal
				return {
					...base,
					trees,
					kind: "modal",
					modal: {
						title: str(data.title),
						components: Array.isArray(data.components)
							? data.components
							: [],
					},
				};
			default:
				return undefined;
		}
	}
	// a message sent or edited: the message as it is after, each field's tree from the
	// last send or edit that sent it
	let trees: PlacedTree[] = [];
	for (const layer of layers)
		trees = [
			...trees.filter((t) => !layer.keys.includes(String(t.path[0]))),
			...layer.trees,
		];
	return {
		...base,
		trees,
		kind: "message",
		message: messageOf(s.message ?? body),
	};
}

/** The part of a context the page draws. */
function payloadOf(c: Context): unknown {
	switch (c.kind) {
		case "message":
			return c.message;
		case "modal":
			return c.modal;
		case "choices":
			return c.choices;
		case "command":
			return c.command;
		case "presence":
			return c.presence;
		case "audit":
			return c.audit;
		case "channel":
			return c.channel;
		case "website":
			return c.page;
	}
}

/** The keys of the entries in `tree`. */
function keysIn(tree: TextNode, out: Set<string>): void {
	if (tree.k === "entry") out.add(tree.key);
	for (const c of childrenOf(tree)) keysIn(c, out);
}

/** The keys of the catalog entries in a context's trees. */
export function keysOf(c: Context): Set<string> {
	const keys = new Set<string>();
	for (const t of c.trees) keysIn(t.tree, keys);
	return keys;
}

/**
 * The words a context shows that no catalog string gave: users' text, numbers' units,
 * or text the bot built some other way (a gap in the recording).
 */
export function untraced(c: Context): string[] {
	const trees = new Map(c.trees.map((t) => [JSON.stringify(t.path), t.tree]));
	const out: string[] = [];
	const words = (s: string) => {
		if (/\p{L}{2}/u.test(s)) out.push(s);
	};
	const walk = (v: unknown, at: (string | number)[], key: string) => {
		if (NOT_TEXT.has(key)) return;
		if (typeof v === "string") {
			const tree = trees.get(JSON.stringify(at));
			if (!tree) return words(v);
			// the text outside the catalogs' entries: a value's (a user's text, a number)
			// or text the bot built some other way (a helper's own text, such as a
			// command's name, is not words)
			const own = (n: TextNode, inCall = false): void => {
				if (n.k === "entry" || n.k === "call") return;
				if (n.k === "str") {
					if (!inCall) words(n.s);
				} else if (n.k === "piece") {
					if (!inCall) words(n.strings.join(""));
					n.values.forEach((x) => own(x, inCall));
				} else if (n.k === "bound") {
					// its own text outside the calls; a value only in a call's arguments is the helper's
					const parts = parseCalls(n.node.strings);
					if (!inCall)
						words(
							parts
								.map((p) => ("text" in p ? p.text : ""))
								.join(""),
						);
					const shown = new Set(
						parts.flatMap((p) => ("value" in p ? [p.value] : [])),
					);
					n.values.forEach((x, i) => own(x, inCall || !shown.has(i)));
				} else childrenOf(n).forEach((x) => own(x, inCall));
			};
			own(tree);
		} else if (Array.isArray(v))
			v.forEach((x, i) => walk(x, [...at, i], key));
		else if (isObj(v))
			for (const [k, x] of Object.entries(v)) walk(x, [...at, k], k);
	};
	walk(payloadOf(c), [], "");
	return out;
}

/** Fields that hold no text: ids, links, the names of commands and options. */
const NOT_TEXT = new Set([
	"custom_id",
	"id",
	"url",
	"proxy_url",
	"filename",
	"value",
	"emoji",
	"name",
	"timestamp",
	"type",
]);

/** A context without what differs between two sends of the same thing (ids, the test). */
function sameness(c: Context): string {
	// the trees too: the same text can be made of other strings
	const { label: _l, names: _n, ...rest } = c;
	return JSON.stringify(rest).replace(/\b\d{15,21}\b/g, "#");
}

export type Recorded = {
	/** when the tests were recorded (ms) */
	at: number;
	contexts: Context[];
	/** an entry's key → the contexts it is in (indexes into `contexts`) */
	byKey: Map<string, number[]>;
};

/** The trees the bot wrote while recording (src/transport/text-trees.ts), by id. */
function readTrees(dir: string): Map<string, PlacedTree[]> {
	const out = new Map<string, PlacedTree[]>();
	for (const f of fs
		.readdirSync(dir)
		.filter((n) => /^trees-.*\.jsonl$/.test(n)))
		for (const line of fs
			.readFileSync(path.join(dir, f), "utf8")
			.split("\n")) {
			if (!line) continue;
			const { id, trees } = JSON.parse(line) as {
				id: string;
				trees: PlacedTree[];
			};
			out.set(id, trees);
		}
	return out;
}

/** What `npm run strings:record` recorded, or undefined if it hasn't run. */
export function readRecorded(root: string): Recorded | undefined {
	const dir = path.join(root, RECORD_DIR);
	if (!fs.existsSync(dir)) return undefined;
	const written = readTrees(dir);
	const treesOf = (id: string) => written.get(id) ?? [];
	const seen = new Set<string>();
	const contexts: Context[] = [];
	for (const f of fs
		.readdirSync(dir)
		.filter((name) => /^\d+\.jsonl$/.test(name))
		.sort())
		for (const line of fs
			.readFileSync(path.join(dir, f), "utf8")
			.split("\n")) {
			if (!line) continue;
			const sent = JSON.parse(line) as Sent;
			const layers = (sent.trees ?? []).map((l) => ({
				trees: treesOf(l.id),
				keys: l.keys,
			}));
			// a bulk command registration sends every command at once
			const each = Array.isArray(sent.body)
				? sent.body.map((body: unknown, i) =>
						contextOf({ ...sent, body }, layers, i),
					)
				: [contextOf(sent, layers)];
			for (const c of each) {
				if (!c) continue;
				const key = sameness(c);
				if (seen.has(key)) continue;
				seen.add(key);
				contexts.push(c);
			}
		}
	if (contexts.length === 0) return undefined;
	const byKey = new Map<string, number[]>();
	contexts.forEach((c, i) => {
		for (const key of keysOf(c))
			byKey.set(key, [...(byKey.get(key) ?? []), i]);
	});
	return { at: fs.statSync(dir).mtimeMs, contexts, byKey };
}
