// Where each string shows, for the string review: the messages, forms, autocomplete
// choices and slash commands the bot sent while the scenario tests ran
// (`npm run strings:record`, sim/fake-discord/record.ts), each kept once, with the strings
// found in it: where the review page's preview (demo/ui/review/preview.ts) finds them, so
// each string is listed in the contexts it can be shown and edited in.

import fs from "node:fs";
import path from "node:path";
import type { Sent } from "../../sim/fake-discord/record.ts";
import type { Entry } from "./extract.mts";
import {
	mapShown,
	stringPattern,
	stringVariants,
} from "../../demo/ui/review/preview.ts";

export const RECORD_DIR = "built/strings-recorded";
/** The strings as they were when the tests were recorded (npm run strings:record). */
export const RECORDED_CATALOG = `${RECORD_DIR}/catalog.json`;

type Names = Record<string, { kind: string; name: string }>;

/** Something the bot sent, as the review page draws it. */
export type Context = { label: string; names: Names } & (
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

/** What a recorded send shows, or undefined (a deferral, a deletion). */
export function contextOf(s: Sent): Context | undefined {
	const base = { label: s.label, names: s.names };
	const body = isObj(s.body) ? s.body : {};
	const response = isObj(s.response) ? s.response : undefined;
	if (s.route.includes("/commands"))
		return {
			...base,
			kind: "command",
			command: {
				name: str(body.name),
				description: str(body.description),
				options: Array.isArray(body.options) ? body.options : [],
			},
		};
	if (s.route.endsWith("/callback")) {
		const data = isObj(body.data) ? body.data : {};
		switch (body.type) {
			case 4: // a message
			case 7: // the message the component was on, updated
				return {
					...base,
					kind: "message",
					message: messageOf(data),
				};
			case 8: // autocomplete
				return {
					...base,
					kind: "choices",
					choices: Array.isArray(data.choices)
						? (data.choices as { name: string }[])
						: [],
				};
			case 9: // a modal
				return {
					...base,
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
	// a message sent or edited: the message as it is after, where the route answers with it
	const m = response && "content" in response ? response : body;
	return { ...base, kind: "message", message: messageOf(m) };
}

/** The texts a context shows, each as its own string. */
export function textsOf(c: Context): string[] {
	const out: string[] = [];
	mapShown(payloadOf(c), (t) => {
		out.push(t);
		return t;
	});
	return out;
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

/** How to find each string: its patterns, each with a part any text with it has. */
export type Finders = {
	id: string;
	find: { part: string; pattern: RegExp }[];
}[];

export function finders(strings: { id: string; text: string }[]): Finders {
	return strings.map((s) => ({
		id: s.id,
		find: stringVariants(s.text, s.text).flatMap(([text]) => {
			const pattern = stringPattern(text);
			if (!pattern) return [];
			// the longest run of the text sent as it is (punctuation may be escaped)
			const part = text
				.split(/\{\}|\{[A-Z][^{}\n]*\}|[!-/:-@[-`{-~\n]/)
				.reduce((a, b) => (b.length > a.length ? b : a), "");
			return [{ part, pattern }];
		}),
	}));
}

/** The ids of the strings a context shows. */
export function stringsIn(c: Context, all: Finders): string[] {
	const texts = textsOf(c);
	const joined = texts.join("\n");
	return all
		.filter((f) =>
			f.find.some(
				({ part, pattern }) =>
					joined.includes(part) &&
					texts.some((t) => {
						pattern.lastIndex = 0;
						return pattern.test(t);
					}),
			),
		)
		.map((f) => f.id);
}

/** A context without what differs between two sends of the same thing (ids, the test). */
function sameness(c: Context): string {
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

/** What `npm run strings:record` recorded, or undefined if it hasn't run. */
export function readRecorded(root: string): Recorded | undefined {
	const dir = path.join(root, RECORD_DIR);
	const catalogFile = path.join(root, RECORDED_CATALOG);
	if (!fs.existsSync(catalogFile)) return undefined;
	const catalog = JSON.parse(fs.readFileSync(catalogFile, "utf8")) as Entry[];
	const seen = new Set<string>();
	const contexts: Context[] = [];
	for (const f of fs
		.readdirSync(dir)
		.filter((name) => name.endsWith(".jsonl"))
		.sort())
		for (const line of fs
			.readFileSync(path.join(dir, f), "utf8")
			.split("\n")) {
			if (!line) continue;
			const sent = JSON.parse(line) as Sent;
			// a bulk command registration sends every command at once
			const each = Array.isArray(sent.body)
				? sent.body.map((body: unknown) => ({ ...sent, body }))
				: [sent];
			for (const one of each) {
				const c = contextOf(one);
				if (!c) continue;
				const key = sameness(c);
				if (seen.has(key)) continue;
				seen.add(key);
				contexts.push(c);
			}
		}
	const find = finders(catalog);
	const byString = new Map<string, number[]>();
	contexts.forEach((c, i) => {
		for (const id of stringsIn(c, find))
			byString.set(id, [...(byString.get(id) ?? []), i]);
	});
	return {
		at: fs.statSync(catalogFile).mtimeMs,
		contexts,
		catalog,
		byString,
	};
}
