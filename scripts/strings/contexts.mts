// Where each string shows, for the string review: the messages, forms, autocomplete
// choices and slash commands the bot sent while the scenario tests ran
// (`npm run strings:record`, sim/fake-discord/record.ts), each kept once, with the trees
// of its texts (src/transport/text-trees.ts), which say exactly which string each part of
// a text is (trees.mts).

import fs from "node:fs";
import path from "node:path";
import type { Sent } from "../../sim/fake-discord/record.ts";
import type { Entry } from "./catalog.mts";
import {
	childrenOf,
	parseCalls,
	type TextNode,
} from "../../src/bot/framework/text-tree.ts";
import { StringIds } from "./trees.mts";

export const RECORD_DIR = "built/strings-recorded";
/** The strings as they were when the tests were recorded (npm run strings:record). */
export const RECORDED_CATALOG = `${RECORD_DIR}/catalog.json`;

type Names = Record<string, { kind: string; name: string }>;

/** A text's tree at its place in what the page draws: `["content"]`, `["components", 0, …]`. */
export type PlacedTree = { path: (string | number)[]; tree: TextNode };

/** Something the bot sent, as the review page draws it, with its texts' trees. */
export type Context = { label: string; names: Names; trees: PlacedTree[] } & (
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
	}
}

/** The strings (their ids) in a context's trees. */
export function stringsIn(c: Context): Set<string> {
	const ids = new Set<string>();
	const walk = (n: TextNode): void => {
		if ((n.k === "piece" || n.k === "str") && n.id) ids.add(n.id);
		childrenOf(n).forEach(walk);
	};
	for (const t of c.trees) walk(t.tree);
	return ids;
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
			// the text of each piece and str that is no string: a value's (a user's text,
			// a number) or text the bot built some other way
			// (a helper's own text, such as a command's name, is not words)
			const own = (n: TextNode, inCall = false): void => {
				if (n.k === "str") {
					if (n.id === undefined && !inCall) words(n.s);
				} else if (n.k === "piece") {
					if (n.id === undefined) words(n.strings.join(""));
					n.values.forEach((x) => own(x, inCall));
				} else if (n.k === "bound") {
					// its own text outside the calls; a value only in a call's arguments is the helper's
					const parts = parseCalls(n.node.strings);
					if (n.node.id === undefined && !inCall)
						words(
							parts
								.map((p) => ("text" in p ? p.text : ""))
								.join(""),
						);
					const shown = new Set(
						parts.flatMap((p) => ("value" in p ? [p.value] : [])),
					);
					n.values.forEach((x, i) => own(x, inCall || !shown.has(i)));
				} else if (n.k === "call") own(n.node, true);
				else childrenOf(n).forEach((x) => own(x, inCall));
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
	/** the strings as they were then */
	catalog: Entry[];
	/** recorded string id → the contexts it is in (indexes into `contexts`) */
	byString: Map<string, number[]>;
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
	const catalogFile = path.join(root, RECORDED_CATALOG);
	if (!fs.existsSync(catalogFile)) return undefined;
	const catalog = JSON.parse(fs.readFileSync(catalogFile, "utf8")) as Entry[];
	const ids = new StringIds(catalog);
	const written = readTrees(dir);
	const treesOf = (id: string) =>
		(written.get(id) ?? []).map((t) => ({
			...t,
			tree: ids.identify(t.tree),
		}));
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
	const byString = new Map<string, number[]>();
	contexts.forEach((c, i) => {
		for (const id of stringsIn(c))
			byString.set(id, [...(byString.get(id) ?? []), i]);
	});
	return {
		at: fs.statSync(catalogFile).mtimeMs,
		contexts,
		catalog,
		byString,
	};
}
