// Where each string shows, for the string review: the messages, forms, autocomplete
// choices and slash commands the bot sent while the scenario tests ran
// (`npm run strings:record`, sim/fake-discord/record.ts), each kept once, with the trees
// of its texts (src/transport/text-trees.ts), which have each catalog text under its key
// (an `entry` node) with what its function was given; and the website's pages, made from
// the same catalogs (src/bot/site/record.ts).

import fs from "node:fs";
import path from "node:path";
import type { Sent } from "../../sim/fake-discord/record.ts";
import type { SiteFile } from "../../src/bot/site/record.ts";
import {
	childrenOf,
	parseCalls,
	type TextNode,
} from "../../src/bot/framework/text-tree.ts";

export const RECORD_DIR = "built/strings-recorded";

type Names = Record<string, { kind: string; name: string }>;

/** A text's tree at its place in what the page draws: `["content"]`, `["components", 0, …]`. */
export type PlacedTree = { path: (string | number)[]; tree: TextNode };

/** A recorded message as the page draws it. */
type SentMessage = {
	content: string;
	embeds: unknown[];
	components: unknown[];
	flags: number;
	attachments: unknown[];
	poll?: unknown;
};

/**
 * What came before something the bot sent, as the page draws it above it: what the test's
 * user did that it answers, and the bot's message they did it on.
 */
type Before =
	/** a user's message */
	| { kind: "said"; user: string; content: string }
	/** a slash command as typed (`/remindme when:5m`), or a message or user command */
	| { kind: "used"; user: string; command: string }
	/** a button pressed, a select chosen in, a form submitted */
	| { kind: "pressed"; user: string; what: string }
	| { kind: "reacted"; user: string; emoji: string }
	| { kind: "joined" | "left"; user: string }
	/** the bot's message before, as recorded (its strings aren't marked) */
	| { kind: "bot"; message: SentMessage };

/** Something the bot sent, as the review page draws it, with its texts' trees. */
export type Context = {
	label: string;
	names: Names;
	trees: PlacedTree[];
	/** what came before it, oldest first */
	before?: Before[];
} & (
	| { kind: "message"; message: SentMessage }
	| { kind: "modal"; modal: { title: string; components: unknown[] } }
	| { kind: "choices"; choices: { name: string }[] }
	| {
			kind: "command";
			command: { name: string; description: string; options: unknown[] };
	  }
	/** the bot's status in the member list ("Watching …") */
	| { kind: "presence"; presence: { name: string } }
	/** an entry of the server's audit log: what the bot did (its route), and why */
	| { kind: "audit"; audit: { action: string; reason: string } }
	/**
	 * a channel the bot made or changed, in the channel list (under its category; a
	 * category is its name alone) and in its header (its topic)
	 */
	| {
			kind: "channel";
			channel: {
				name: string;
				topic: string;
				category: string;
				isCategory: boolean;
			};
	  }
	/** a page of the website, its sidebar, or its description on top.gg (src/bot/site/record.ts) */
	| { kind: "website"; website: SiteFile }
);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
	typeof v === "object" && v != null && !Array.isArray(v);

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** The name the fake gave id `id`, if any. */
const nameIn = (names: Names, id: string): string | undefined =>
	Object.hasOwn(names, id) ? names[id]!.name : undefined;

/** A sent message's parts the page draws (an edit sends only what changes). */
function messageOf(m: Obj): SentMessage {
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

/** The routes a message is sent or edited with. */
const SENDS_MESSAGE =
	/^(?:(?:POST|PATCH) \/channels\/:channel\/messages(?:\/:message)?|(?:POST|PATCH) \/webhooks\/.*)$/;

/** What a route the bot gives a reason with does, as the audit log says it. */
function actionOf(route: string): string {
	const [verb = "", r = ""] = route.split(" ");
	if (/\/bans\//.test(r))
		return verb === "DELETE" ? "unbanned a member" : "banned a member";
	if (/\/members\/:user\/roles\//.test(r))
		return verb === "DELETE"
			? "took a role from a member"
			: "gave a member a role";
	if (/^\/channels\/:channel$/.test(r))
		return verb === "DELETE" ? "deleted a channel" : "changed a channel";
	if (/\/guilds\/:guild\/channels$/.test(r)) return "made a channel";
	if (/permissions/.test(r)) return "changed a channel's permissions";
	if (/emojis/.test(r)) return "changed an emoji";
	if (/members\/:user$/.test(r)) return "changed a member";
	if (/messages/.test(r)) return "deleted messages";
	return "made changes";
}

/**
 * The audit log entry of a send with a reason: the reason's tree, from the path the bot
 * recorded it at (src/transport/text-trees.ts).
 */
function auditContextOf(
	s: Sent,
	layers: { trees: PlacedTree[]; keys: string[] }[] = [],
): Context | undefined {
	if (s.reason === undefined) return undefined;
	const trees = (layers.at(-1)?.trees ?? [])
		.filter((t) => t.path[0] === "auditLogReason")
		.map((t) => ({ ...t, path: ["reason"] }));
	return {
		label: s.label,
		names: s.names,
		trees,
		kind: "audit",
		audit: { action: actionOf(s.route), reason: s.reason },
	};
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
	if (s.kind === "presence") {
		const activity = (
			Array.isArray(body.activities) ? body.activities[0] : {}
		) as Obj;
		return {
			...base,
			trees: sent,
			kind: "presence",
			presence: { name: str(activity.name) },
		};
	}
	if (
		/^(POST \/guilds\/:guild\/channels|PATCH \/channels\/:channel)$/.test(
			s.route,
		)
	) {
		if (body.name === undefined && body.topic === undefined)
			return undefined;
		const parent = str(body.parent_id);
		const own = s.channel ? nameIn(s.names, s.channel) : undefined;
		return {
			...base,
			trees: sent.filter(
				(t) => t.path[0] === "name" || t.path[0] === "topic",
			),
			kind: "channel",
			channel: {
				name: str(body.name) || own || "channel",
				topic: str(body.topic),
				category: (parent && nameIn(s.names, parent)) || "",
				isCategory: body.type === 4,
			},
		};
	}
	if (!SENDS_MESSAGE.test(s.route)) return undefined;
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

/**
 * A message with the texts of the text files sent with it (the fake keeps an upload's text,
 * sim/fake-discord/rest.ts) in its attachments, where the bot wrote the text's tree (at
 * `["files", n, "text"]`, src/transport/text-trees.ts): Discord shows a text file's start.
 */
function withFiles(
	c: Context | undefined,
	s: Sent,
	sent: readonly PlacedTree[],
): Context | undefined {
	if (c?.kind !== "message" || !isObj(s.body)) return c;
	const files = Array.isArray(s.body._files)
		? (s.body._files as { filename: string; content: string }[])
		: [];
	const attachments = [...c.message.attachments] as Obj[];
	const trees = [...c.trees];
	files.forEach((f, n) => {
		const text = sent.find(
			(t) =>
				t.path.length === 3 &&
				t.path[0] === "files" &&
				t.path[1] === n &&
				t.path[2] === "text",
		);
		if (!text) return;
		let i = attachments.findIndex((a) => a.filename === f.filename);
		if (i < 0) i = attachments.push({ filename: f.filename }) - 1;
		attachments[i] = { ...attachments[i], text: f.content };
		trees.push({ path: ["attachments", i, "text"], tree: text.tree });
	});
	return { ...c, trees, message: { ...c.message, attachments } };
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
			return c.website;
	}
}

/**
 * The keys of the entries in `tree`. A text in a list of objects (`samples: [{ what, body }]`)
 * is keyed by its field (`….samples.what`, with `items`), while the string is the whole list
 * (`….samples`): such a key counts for each key it is under.
 */
function keysIn(tree: TextNode, out: Set<string>): void {
	if (tree.k === "entry") {
		out.add(tree.key);
		if (tree.items)
			for (
				let at = tree.key.lastIndexOf(".");
				at > 0;
				at = tree.key.lastIndexOf(".", at - 1)
			)
				out.add(tree.key.slice(0, at));
	}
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
	// a page's HTML is the website's own; the panels on it are recorded as messages
	if (c.kind === "website") return [];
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
	const { label: _l, names: _n, before: _b, ...rest } = c;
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

/**
 * What `npm run strings:record` recorded, or undefined if it hasn't run. `dir`: where it
 * recorded to, when not RECORD_DIR (its `--dir`).
 */
export function readRecorded(
	root: string,
	dir = path.join(root, RECORD_DIR),
): Recorded | undefined {
	if (!fs.existsSync(dir)) return undefined;
	const written = readTrees(dir);
	const treesOf = (id: string) => written.get(id) ?? [];
	const seen = new Set<string>();
	const contexts: Context[] = [];
	for (const f of fs
		.readdirSync(dir)
		.filter((name) => /^\d+\.jsonl$/.test(name))
		.sort()) {
		/** what this file recorded so far, in order: what came before each send */
		const history: Sent[] = [];
		for (const line of fs
			.readFileSync(path.join(dir, f), "utf8")
			.split("\n")) {
			if (!line) continue;
			const sent = JSON.parse(line) as Sent;
			const before = beforeOf(sent, history);
			history.push(sent);
			if (sent.kind === "user") continue;
			const layers = (sent.trees ?? []).map((l) => ({
				trees: treesOf(l.id),
				keys: l.keys,
			}));
			// a bulk command registration sends every command at once
			const each = Array.isArray(sent.body)
				? sent.body.map((body: unknown, i) =>
						contextOf({ ...sent, body }, layers, i),
					)
				: [
						withFiles(
							contextOf(sent, layers),
							sent,
							layers.at(-1)?.trees ?? [],
						),
						auditContextOf(sent, layers),
					];
			for (const made of each) {
				if (!made) continue;
				const c = before.length ? { ...made, before } : made;
				const key = sameness(c);
				if (seen.has(key)) continue;
				seen.add(key);
				contexts.push(c);
			}
		}
	}
	contexts.push(...readSite(dir));
	if (contexts.length === 0) return undefined;
	const byKey = new Map<string, number[]>();
	contexts.forEach((c, i) => {
		for (const key of keysOf(c))
			byKey.set(key, [...(byKey.get(key) ?? []), i]);
	});
	return { at: fs.statSync(dir).mtimeMs, contexts, byKey };
}

/** The website's pages as recorded (src/bot/site/record.ts), if it was. */
function readSite(dir: string): Context[] {
	const file = path.join(dir, "site.jsonl");
	if (!fs.existsSync(file)) return [];
	return fs
		.readFileSync(file, "utf8")
		.split("\n")
		.filter(Boolean)
		.map((line) => {
			const { website, trees } = JSON.parse(line) as {
				website: SiteFile;
				trees: PlacedTree[];
			};
			return {
				label: "the website",
				names: {},
				trees,
				kind: "website",
				website,
			};
		});
}

/** How many records back a send's trigger may be. */
const LOOK_BACK = 40;

/** What a test's user did, as it shows above what the bot answered (Before). */
function userBefore(e: Sent): Before[] {
	const d = isObj(e.body) ? e.body : {};
	const nameOf = (u: unknown): string => {
		const user = isObj(u) ? u : {};
		const id = str(user.id);
		return (
			nameIn(e.names, id) ??
			(str(user.global_name) || str(user.username) || "someone")
		);
	};
	const member = isObj(d.member) ? d.member : {};
	const user = nameOf(d.author ?? d.user ?? member.user);
	switch (e.route) {
		case "MESSAGE_CREATE":
			return [{ kind: "said", user, content: str(d.content) }];
		case "MESSAGE_REACTION_ADD": {
			const emoji = isObj(d.emoji) ? d.emoji : {};
			return [
				{
					kind: "reacted",
					user: nameIn(e.names, str(d.user_id)) ?? "someone",
					emoji: str(emoji.name),
				},
			];
		}
		case "GUILD_MEMBER_ADD":
			return [{ kind: "joined", user }];
		case "GUILD_MEMBER_REMOVE":
			return [{ kind: "left", user }];
		case "INTERACTION_CREATE":
			return interactionBefore(d, user);
		default:
			return [];
	}
}

/** A slash command's options as typed: `when:5m message:hi`, subcommands as words. */
function optionsText(options: unknown): string {
	if (!Array.isArray(options)) return "";
	return options
		.map((o: unknown) => {
			const opt = isObj(o) ? o : {};
			if (Array.isArray(opt.options))
				return [str(opt.name), optionsText(opt.options)]
					.filter(Boolean)
					.join(" ");
			const v = opt.value;
			return `${str(opt.name)}:${typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : ""}`;
		})
		.join(" ");
}

/** The label of component `id` in `components`: a button's, or a select's placeholder. */
function componentLabel(components: unknown, id: string): string | undefined {
	if (!Array.isArray(components)) return undefined;
	for (const c of components) {
		if (!isObj(c)) continue;
		if (c.custom_id === id)
			return str(c.label) || str(c.placeholder) || undefined;
		const inner =
			componentLabel(c.components, id) ??
			componentLabel([c.accessory, c.component].filter(isObj), id);
		if (inner) return inner;
	}
	return undefined;
}

/** What an interaction shows above its answer: the command used, or what was pressed on what. */
function interactionBefore(d: Obj, user: string): Before[] {
	const data = isObj(d.data) ? d.data : {};
	switch (d.type) {
		case 2: // a command
			return [
				{
					kind: "used",
					user,
					command:
						data.type === 1 || data.type === undefined
							? ["/" + str(data.name), optionsText(data.options)]
									.filter(Boolean)
									.join(" ")
							: `${str(data.name)} (from the ${data.type === 3 ? "message" : "user"}'s Apps menu)`,
				},
			];
		case 3: {
			// a component, on the bot's message
			const message = isObj(d.message) ? d.message : {};
			const label = componentLabel(
				message.components,
				str(data.custom_id),
			);
			const values = Array.isArray(data.values)
				? data.values.map(String)
				: [];
			return [
				{ kind: "bot", message: messageOf(message) },
				{
					kind: "pressed",
					user,
					what: values.length
						? `chose ${values.join(", ")}${label ? ` in “${label}”` : ""}`
						: `pressed “${label ?? "a button"}”`,
				},
			];
		}
		case 5: // a form
			return [{ kind: "pressed", user, what: "submitted the form" }];
		default:
			return [];
	}
}

/**
 * What came before `s` in its test (`history`: what was recorded before it in its file):
 * the last thing a user did in its channel (or, for a send with no channel, the last join
 * or leave), shown above it.
 */
function beforeOf(s: Sent, history: readonly Sent[]): Before[] {
	if (s.kind === "user") return [];
	const users = history
		.slice(-LOOK_BACK)
		.filter((h) => h.label === s.label && h.kind === "user")
		.reverse();
	const trigger =
		users.find((u) => s.channel !== undefined && u.channel === s.channel) ??
		users.find(
			(u) =>
				u.route === "GUILD_MEMBER_ADD" ||
				u.route === "GUILD_MEMBER_REMOVE",
		);
	return trigger ? userBefore(trigger) : [];
}
