// Where each string shows, for the string review: the messages, forms, autocomplete
// choices and slash commands the bot sent while the scenario tests ran
// (`npm run strings:record`, sim/fake-discord/record.ts), each kept once, with the strings
// in it, read from the marks the recording build puts around each string
// (sim/string-marks.ts, marked-build.mts).

import fs from "node:fs";
import path from "node:path";
import type { Sent } from "../../sim/fake-discord/record.ts";
import type { Entry } from "./catalog.mts";
import { mapShown } from "../../demo/ui/review/preview.ts";
import { readMarks } from "../../sim/string-marks.ts";
import { placesOf } from "./marked-build.mts";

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
	// a message sent or edited: the message as it is after
	return { ...base, kind: "message", message: messageOf(s.message ?? body) };
}

/** The texts a context shows, each as its own string. */
function textsOf(c: Context): string[] {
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

/** The places (sim/string-marks.ts) of the strings a context shows, and how many marks are cut. */
export function placesIn(c: Context): { places: number[]; broken: number } {
	const places = new Set<number>();
	let broken = 0;
	for (const t of textsOf(c)) {
		const r = readMarks(t);
		broken += r.broken;
		for (const sp of r.spans) places.add(sp.place);
	}
	return { places: [...places], broken };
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
	/** strings whose end mark is missing where they were sent (cut by the code) */
	broken: number;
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
	const places = placesOf(catalog);
	const byString = new Map<string, number[]>();
	let broken = 0;
	contexts.forEach((c, i) => {
		const found = placesIn(c);
		broken += found.broken;
		for (const id of new Set(found.places.map((p) => places[p]?.id)))
			if (id) byString.set(id, [...(byString.get(id) ?? []), i]);
	});
	return {
		at: fs.statSync(catalogFile).mtimeMs,
		contexts,
		catalog,
		byString,
		broken,
	};
}
