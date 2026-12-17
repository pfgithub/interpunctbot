// Examples of the strings no test made the bot send, for the string review: each such entry
// is called with values made up from its parameters (their types and names: a `channel` is a
// channel's mention, an `n` is 1 and 3, a boolean both ways) and put where it shows (the
// surface: a message, a button, a slash command's description, the bot's status, an audit
// log entry, a channel's name or topic, a help page, the website), chosen from where the
// code uses it (usage.mts). A string the code gives to another entry (a game's tie reason)
// shows in that entry, in one of its recorded contexts where it has one.

import ts from "typescript";
import type { Entry } from "./catalog.mts";
import type { Context, PlacedTree } from "./contexts.mts";
import { usesOf, type Usage } from "./usage.mts";
import type { EntryArg, TextNode } from "../../src/bot/framework/text-tree.ts";

type EntryNode = Extract<TextNode, { k: "entry" }>;
type Names = Context["names"];

/** The made-up server's ids, and what they name. */
const IDS = {
	channel: "100000000000000001",
	otherChannel: "100000000000000002",
	role: "100000000000000003",
	otherRole: "100000000000000004",
	user: "100000000000000005",
	otherUser: "100000000000000006",
} as const;
const NAMES: Names = {
	[IDS.channel]: { kind: "channel", name: "general" },
	[IDS.otherChannel]: { kind: "channel", name: "announcements" },
	[IDS.role]: { kind: "role", name: "Moderators" },
	[IDS.otherRole]: { kind: "role", name: "Helpers" },
	[IDS.user]: { kind: "user", name: "Alex" },
	[IDS.otherUser]: { kind: "user", name: "Sam" },
};

/** A made-up value: what is given (its kinds, as the parameter's type allows) and how it reads. */
type Sample = { text: string; plain: string; number?: number };

/** What a parameter's name says it is, as text: `channel` → a channel's mention. */
const BY_NAME: [RegExp, Sample, Sample?][] = [
	[
		/^(channels?|where|category|in)$/i,
		{ text: `<#${IDS.channel}>`, plain: "#general" },
		{ text: `<#${IDS.otherChannel}>`, plain: "#announcements" },
	],
	[
		/^roles?$/i,
		{ text: `<@&${IDS.role}>`, plain: "Moderators" },
		{ text: `<@&${IDS.otherRole}>`, plain: "Helpers" },
	],
	[
		/^(users?|members?|players?|winner|loser|opponent|creator|author|by|taker|owner|who|whose|runner|closer|mention|person)$/i,
		{ text: `<@${IDS.user}>`, plain: "Alex" },
		{ text: `<@${IDS.otherUser}>`, plain: "Sam" },
	],
	[
		/^(link|url|address)$/i,
		{
			text: "https://discord.com/channels/1/2/3",
			plain: "https://discord.com/channels/1/2/3",
		},
	],
	[
		/^(command|call|use|play|typed|usage|open)$/i,
		{ text: "`/example`", plain: "/example" },
	],
	[
		/^(icon|emoji|loading|success|failure|warning)$/i,
		{ text: "✅", plain: "✅" },
	],
	[/^(duration|time|after)$/i, { text: "5 minutes", plain: "5 minutes" }],
	[/^(file|filename)$/i, { text: "`photo.png`", plain: "photo.png" }],
	[/^(square)$/i, { text: "B4", plain: "B4" }],
	[/^(ship)$/i, { text: "Cruiser", plain: "Cruiser" }],
	[
		/^(question)$/i,
		{ text: "Delete every rule?", plain: "Delete every rule?" },
	],
	[/^(game|title)$/i, { text: "Tic tac toe", plain: "Tic tac toe" }],
	[/^(name|area|settings)$/i, { text: "Example", plain: "Example" }],
	[/^(level)$/i, { text: "3", plain: "3" }],
	[/^(trophies)$/i, { text: "🏆🏆", plain: "🏆🏆" }],
];

/** What a number parameter is, by its name: a count reads both as one and as more. */
function numbersFor(name: string, source: string): number[] {
	if (/^(seconds|since|at|when)$/i.test(name)) return [1767225600];
	if (/^servers$/i.test(name)) return [1234];
	if (/^(max|limit|room)$/i.test(name)) return [25];
	if (/^(megabytes|mb)$/i.test(name)) return [25];
	if (/^(s|secs)$/i.test(name)) return [90];
	if (/^(place|rank)$/i.test(name)) return [2];
	return /plural|=== 1|> 1|!== 1/.test(source) ? [1, 3] : [3];
}

/** The types the strings file declares (`type Sentence = { … }`), by name. */
function localTypes(file: ts.SourceFile): Map<string, ts.TypeNode> {
	const out = new Map<string, ts.TypeNode>();
	const visit = (n: ts.Node) => {
		if (ts.isTypeAliasDeclaration(n)) out.set(n.name.text, n.type);
		if (ts.isInterfaceDeclaration(n))
			out.set(
				n.name.text,
				ts.factory.createTypeLiteralNode(
					n.members.filter(ts.isPropertySignature),
				),
			);
		ts.forEachChild(n, visit);
	};
	visit(file);
	return out;
}

/** The function an entry's code is, if it is one. */
function functionOf(entry: Entry): ts.SignatureDeclarationBase | undefined {
	const code =
		entry.kind === "method" ? `({ ${entry.source} })` : `(${entry.source})`;
	const file = ts.createSourceFile(
		"entry.ts",
		code,
		ts.ScriptTarget.Latest,
		true,
	);
	let found: ts.SignatureDeclarationBase | undefined;
	const visit = (n: ts.Node) => {
		if (found) return;
		if (
			ts.isArrowFunction(n) ||
			ts.isFunctionExpression(n) ||
			ts.isMethodDeclaration(n) ||
			ts.isFunctionDeclaration(n)
		) {
			found = n;
			return;
		}
		// only the function the entry is, not one inside a value (`plural(n, …)`)
		if (
			ts.isParenthesizedExpression(n) ||
			ts.isExpressionStatement(n) ||
			ts.isSourceFile(n) ||
			ts.isObjectLiteralExpression(n)
		)
			ts.forEachChild(n, visit);
	};
	visit(file);
	return found;
}

/** The values to try for a parameter of type `type` named `name` (the first is the usual one). */
function valuesFor(
	name: string,
	type: ts.TypeNode | undefined,
	types: ReadonlyMap<string, ts.TypeNode>,
	source: string,
	depth = 0,
): EntryArg[] {
	const sample = BY_NAME.find(([re]) => re.test(name));
	const placeholder: Sample = { text: `‹${name}›`, plain: `‹${name}›` };
	const [one, two] = sample ? [sample[1], sample[2]] : [placeholder];
	if (!type) return [one.text];
	if (depth > 4) return [one.plain];
	if (ts.isParenthesizedTypeNode(type))
		return valuesFor(name, type.type, types, source, depth + 1);
	if (ts.isTypeOperatorNode(type))
		return valuesFor(name, type.type, types, source, depth + 1);
	if (ts.isArrayTypeNode(type)) {
		const item = valuesFor(
			name.replace(/s$/, ""),
			type.elementType,
			types,
			source,
			depth + 1,
		)[0]!;
		const other =
			two &&
			valuesFor(name, type.elementType, types, source, depth + 1)[0] ===
				item
				? swap(item, one, two)
				: item;
		return [{ list: [item, other] }, { list: [item] }];
	}
	if (ts.isUnionTypeNode(type)) {
		const literals = type.types.filter(ts.isLiteralTypeNode);
		if (literals.length && literals.length === type.types.length)
			return literals.map((l) => literalOf(l));
		// text where text is taken; a plain string where only that is
		const kinds = type.types.map((t) => t.getText());
		if (kinds.includes("string")) return [one.plain];
		if (kinds.includes("Text"))
			return [{ text: { k: "str", s: one.text } }];
		if (kinds.includes("Plain"))
			return [{ plain: { k: "str", s: one.plain } }];
		return valuesFor(name, type.types[0], types, source, depth + 1);
	}
	if (ts.isLiteralTypeNode(type)) return [literalOf(type)];
	if (ts.isTypeLiteralNode(type)) {
		const fields = type.members.filter(ts.isPropertySignature);
		const each = fields.map(
			(f) =>
				[
					f.name.getText(),
					f.questionToken
						? undefined
						: valuesFor(
								f.name.getText(),
								f.type,
								types,
								source,
								depth + 1,
							)[0]!,
				] as const,
		);
		return [
			{
				object: each.flatMap(([k, v]) =>
					v === undefined ? [] : [[k, v] as const],
				),
			},
		];
	}
	if (ts.isTypeReferenceNode(type)) {
		const ref = type.typeName.getText();
		if (ref === "Text") return [{ text: { k: "str", s: one.text } }];
		if (ref === "Plain") return [{ plain: { k: "str", s: one.plain } }];
		if (ref === "Date") return [{ date: "2026-01-01T12:00:00.000Z" }];
		if (ref === "ReadonlyArray" || ref === "Array")
			return valuesFor(
				name,
				ts.factory.createArrayTypeNode(type.typeArguments![0]!),
				types,
				source,
				depth + 1,
			);
		const local = types.get(ref);
		if (local) return valuesFor(name, local, types, source, depth + 1);
		return [{ text: { k: "str", s: one.text } }];
	}
	switch (type.kind) {
		case ts.SyntaxKind.NumberKeyword:
			return numbersFor(name, source);
		case ts.SyntaxKind.BooleanKeyword:
			return [true, false];
		case ts.SyntaxKind.StringKeyword:
			return [one.plain];
		default:
			return [one.plain];
	}
}

/** A list's second item: the other sample of its kind, where `item` is the first. */
function swap(item: EntryArg, one: Sample, two: Sample): EntryArg {
	if (typeof item === "string") return item === one.plain ? two.plain : item;
	if (typeof item === "object" && item && "text" in item)
		return { text: { k: "str", s: two.text } };
	if (typeof item === "object" && item && "plain" in item)
		return { plain: { k: "str", s: two.plain } };
	return item;
}

function literalOf(l: ts.LiteralTypeNode): EntryArg {
	const lit = l.literal;
	if (ts.isStringLiteral(lit)) return lit.text;
	if (ts.isNumericLiteral(lit)) return Number(lit.text);
	if (lit.kind === ts.SyntaxKind.TrueKeyword) return true;
	if (lit.kind === ts.SyntaxKind.FalseKeyword) return false;
	return null;
}

/** A made-up text as it reads: its mentions as the names they show. */
function named(s: string): string {
	return s.replace(/<(#|@&|@)(\d+)>/g, (all, kind: string, id: string) =>
		Object.hasOwn(NAMES, id)
			? (kind === "#" ? "#" : "@") + NAMES[id]!.name
			: all,
	);
}

/** How an argument reads in an example's label. */
function argLabel(a: EntryArg): string {
	if (a == null) return "null";
	if (typeof a === "string") return JSON.stringify(named(a));
	if (typeof a !== "object") return JSON.stringify(a);
	if ("text" in a && a.text.k === "str") return named(a.text.s);
	if ("plain" in a && a.plain.k === "str") return a.plain.s;
	if ("list" in a) return `[${a.list.map(argLabel).join(", ")}]`;
	if ("object" in a)
		return `{ ${a.object.map(([k, v]) => `${k}: ${argLabel(v)}`).join(", ")} }`;
	if ("date" in a) return a.date;
	return "…";
}

/** The arguments to call an entry with, each a different example (at most 4); [[]]: none. */
export function argsFor(
	entry: Entry,
	file: ts.SourceFile,
): { args: EntryArg[]; label: string }[] {
	const fn = functionOf(entry);
	if (!fn) return [{ args: [], label: "" }];
	const types = localTypes(file);
	const params = fn.parameters.map((p) => ({
		name: ts.isIdentifier(p.name) ? p.name.text : "value",
		values: valuesFor(
			ts.isIdentifier(p.name) ? p.name.text : "value",
			p.type,
			types,
			entry.source,
		),
	}));
	// (each has at least one: `!` would take null, a value, out of the type)
	const first = params.map((p) => p.values[0] as EntryArg);
	const out = [first];
	// each other value of one parameter, the rest as usual
	for (const [i, p] of params.entries())
		for (const v of p.values.slice(1)) {
			if (out.length >= 4) break;
			out.push(first.map((x, j) => (j === i ? v : x)));
		}
	return out.map((args) => ({
		args,
		label: params
			.map((p, i) => `${p.name} = ${argLabel(args[i]!)}`)
			.join(", "),
	}));
}

/** Where a string shows, as the review draws it. */
export type Surface =
	| "message"
	| "error"
	| "button"
	| "select"
	| "embedTitle"
	| "modal"
	| "command"
	| "option"
	| "presence"
	| "audit"
	| "channelName"
	| "categoryName"
	| "channelTopic"
	| "help"
	| "website";

/** Calls that answer with an error, a refusal or a warning. */
const ERROR_CALLS =
	/^(fail|refuse|why|because|warning|denial|ArgError|UserError|reject|problem|bad)$/;

/** Where entry `key` shows, from its key and where the code uses it. */
export function surfaceOf(key: string, uses: readonly Usage[]): Surface {
	const u = uses[0];
	const slot = u && "slot" in u ? u.slot : "";
	const call = u && "call" in u ? u.call : "";
	const file = u?.file ?? "";
	const leaf = key.split(".").at(-1)!;
	if (file === "src/bot/activity.ts" || key === "framework.activity")
		return "presence";
	if (
		/\.audit\b|audit[A-Z]|[a-z]Reason$/.test(key) ||
		/reason|audit/i.test(slot) ||
		/^(ban|kick|auditReason|editChannel|addRole|removeRole|timeout)$/.test(
			call,
		)
	)
		return "audit";
	if (key.startsWith("framework.site.") || file.startsWith("src/bot/site/"))
		return "website";
	if (/topic/i.test(leaf) || slot === "topic") return "channelTopic";
	if (/categoryName/.test(leaf)) return "categoryName";
	if (/Name$/.test(leaf) && /channel|category|transcripts/i.test(key))
		return "channelName";
	if (
		/^(examples|extendedDescription|detail|overview|summary|more|body)$/.test(
			leaf,
		) ||
		/\.(docs|pages|argPages|guide)\./.test(key) ||
		/^(examples|extendedDescription|detail|overview)$/.test(slot) ||
		/^(guidePage|hiddenDocs|docsSeq|docsPage|docsCall)$/.test(call) ||
		file.includes("/docs/")
	)
		return "help";
	if (leaf === "description" || /Description$/.test(leaf)) return "command";
	if (slot === "description" && /\.args\.|^[^.]+\.[^.]+\.[^.]+$/.test(key))
		return "option";
	if (slot === "label") return "button";
	if (slot === "placeholder") return "select";
	if (slot === "title")
		return /modal|form/i.test(file) ? "modal" : "embedTitle";
	if (ERROR_CALLS.test(call) || /^(error|problem|why|whyNot)$/i.test(slot))
		return "error";
	return "message";
}

/** What a surface is called in a context's label. */
const SURFACE_LABEL: Record<Surface, string> = {
	message: "a message",
	error: "an error reply",
	button: "a button",
	select: "a select menu",
	embedTitle: "an embed's title",
	modal: "a form",
	command: "a slash command",
	option: "a slash command's option",
	presence: "the bot's status",
	audit: "the audit log",
	channelName: "a channel's name",
	categoryName: "a category's name",
	channelTopic: "a channel's topic",
	help: "a help page",
	website: "the website",
};

/** A command's or option's name from a key: `fun.award.user` → `award`, `user`. */
function commandNames(key: string): { command: string; option: string } {
	const parts = key.split(".").filter((p) => p !== "args" && p !== "docs");
	const leaf = parts.at(-1)!;
	const path = /description$/i.test(leaf) ? parts.slice(0, -1) : parts;
	const lower = (s: string) => s.toLowerCase();
	return {
		command: lower(path.at(-2) ?? path.at(-1) ?? "command"),
		option: lower(path.at(-1) ?? "option"),
	};
}

/** A context showing `tree` on `surface`. */
function contextOn(
	surface: Surface,
	key: string,
	tree: TextNode,
	label: string,
): Context {
	const base = { label, names: NAMES, example: true as const };
	const at = (path: (string | number)[]): PlacedTree[] => [{ path, tree }];
	const message = (
		m: Partial<Extract<Context, { kind: "message" }>["message"]>,
		path: (string | number)[],
	): Context => ({
		...base,
		kind: "message",
		trees: at(path),
		message: {
			content: "",
			embeds: [],
			components: [],
			flags: 0,
			attachments: [],
			...m,
		},
	});
	switch (surface) {
		case "presence":
			return {
				...base,
				kind: "presence",
				trees: at(["name"]),
				presence: { name: "" },
			};
		case "audit":
			return {
				...base,
				kind: "audit",
				trees: at(["reason"]),
				audit: { reason: "" },
			};
		case "channelName":
		case "categoryName":
		case "channelTopic": {
			const field =
				surface === "channelTopic"
					? "topic"
					: surface === "categoryName"
						? "category"
						: "name";
			return {
				...base,
				kind: "channel",
				trees: at([field]),
				channel: {
					name: "general",
					topic: "",
					category: "Text channels",
					[field]: "",
				},
			};
		}
		case "website":
			return {
				...base,
				kind: "website",
				trees: at(["body"]),
				page: { body: "" },
			};
		case "command":
		case "option": {
			const { command, option } = commandNames(key);
			return surface === "command"
				? {
						...base,
						kind: "command",
						trees: at(["description"]),
						command: {
							name: command,
							description: "",
							options: [],
						},
					}
				: {
						...base,
						kind: "command",
						trees: at(["options", 0, "description"]),
						command: {
							name: command,
							description: "",
							options: [{ name: option, description: "" }],
						},
					};
		}
		case "modal":
			return {
				...base,
				kind: "modal",
				trees: at(["title"]),
				modal: {
					title: "",
					components: [
						{
							type: 1,
							components: [
								{
									type: 4,
									custom_id: "x",
									style: 1,
									label: "…",
								},
							],
						},
					],
				},
			};
		case "button":
			return message(
				{
					components: [
						{
							type: 1,
							components: [
								{
									type: 2,
									style: 2,
									custom_id: "x",
									label: "",
								},
							],
						},
					],
				},
				["components", 0, "components", 0, "label"],
			);
		case "select":
			return message(
				{
					components: [
						{
							type: 1,
							components: [
								{
									type: 3,
									custom_id: "x",
									placeholder: "",
									options: [],
								},
							],
						},
					],
				},
				["components", 0, "components", 0, "placeholder"],
			);
		case "embedTitle":
			return message({ embeds: [{ title: "" }] }, ["embeds", 0, "title"]);
		case "error":
			return {
				...message({ flags: 64 }, ["content"]),
				trees: at(["content"]).map((t) => ({
					...t,
					tree: { k: "seq", nodes: [{ k: "str", s: "❌ " }, t.tree] },
				})),
			};
		case "help":
		case "message":
			return message({}, ["content"]);
	}
}

/** An entry node for `key`, called with `args`, its text to be made (Evaluator.rebuild). */
const entryNode = (key: string, args: readonly EntryArg[]): EntryNode => ({
	k: "entry",
	key,
	node: { k: "str", s: "" },
	...(args.length ? { args } : {}),
});

/**
 * `tree` with `fn` of each entry node of `key` in it (in what entries were given too, where
 * a rebuilt tree takes its text from), or undefined where there is none.
 */
function replaceEntry(
	tree: TextNode,
	key: string,
	fn: (n: EntryNode) => TextNode,
): TextNode | undefined {
	let done = false;
	const walk = (v: unknown): unknown => {
		if (Array.isArray(v)) return v.map(walk);
		if (typeof v !== "object" || v == null) return v;
		const o = v as Record<string, unknown>;
		const out = Object.fromEntries(
			Object.entries(o).map(([k, x]) => [k, walk(x)]),
		);
		if (o.k === "entry" && o.key === key) {
			done = true;
			return fn(out as EntryNode);
		}
		return out;
	};
	const t = walk(tree) as TextNode;
	return done ? t : undefined;
}

export type ExampleInput = {
	/** the catalog's entries with text */
	catalog: readonly Entry[];
	/** each strings file, parsed */
	files: ReadonlyMap<string, ts.SourceFile>;
	/** where the code uses each key (readUsages) */
	usages: ReadonlyMap<string, readonly Usage[]>;
	/** the recorded contexts */
	recorded: readonly Context[];
	/** each key's recorded contexts (indexes into `recorded`) */
	byKey: ReadonlyMap<string, readonly number[]>;
};

/**
 * Contexts that show each entry `keys` names (none recorded it): made-up examples, on the
 * surface each shows on, or in a recorded context of the entry it is given to.
 */
export function exampleContexts(
	input: ExampleInput,
	keys: readonly string[],
): Context[] {
	const entries = new Map(input.catalog.map((e) => [e.key, e]));
	const out: Context[] = [];

	/** The trees showing `key` as `node` (its text), each with its surface and label. */
	const showing = (
		key: string,
		node: (args: readonly EntryArg[]) => TextNode,
		depth: number,
	): Context[] => {
		const entry = entries.get(key);
		if (!entry) return [];
		const uses = usesOf(input.usages, key);
		const given = uses.find(
			(u): u is Extract<Usage, { argOf: string }> =>
				"argOf" in u && u.index >= 0,
		);
		// given to another entry: in that entry's text
		if (given && depth < 3 && entries.has(given.argOf)) {
			const parent = given.argOf;
			const into = (args: readonly EntryArg[]): EntryArg[] => {
				const a = [...args];
				a[given.index] = { plain: node([]) };
				return a;
			};
			const rec = input.byKey.get(parent)?.[0];
			if (rec !== undefined) {
				const c = input.recorded[rec]!;
				for (const [i, t] of c.trees.entries()) {
					const tree = replaceEntry(t.tree, parent, (n) => ({
						...n,
						args: into(n.args ?? []),
					}));
					if (tree)
						return [
							{
								...c,
								example: true,
								label: `${c.label}, with this string put in`,
								trees: c.trees.map((x, j) =>
									j === i ? { ...x, tree } : x,
								),
							},
						];
				}
			}
			const parentEntry = entries.get(parent)!;
			const file = input.files.get(parentEntry.location.file);
			const first = file ? argsFor(parentEntry, file)[0] : undefined;
			return showing(
				parent,
				() => entryNode(parent, into(first?.args ?? [])),
				depth + 1,
			);
		}
		const file = input.files.get(entry.location.file);
		const surface = surfaceOf(key, uses);
		const variants = file
			? argsFor(entry, file)
			: [{ args: [], label: "" }];
		return variants.map((v) => {
			const tree = arrayItems(entry, v.args) ?? node(v.args);
			return contextOn(
				surface,
				key,
				tree,
				`On ${SURFACE_LABEL[surface]}, made up: no test sends it${v.label ? ` (${v.label})` : ""}`,
			);
		});
	};

	for (const key of keys)
		out.push(...showing(key, (args) => entryNode(key, args), 0));
	return out;
}

/** A list's items, one per line, where entry `entry` is a list of texts (`examples`). */
function arrayItems(
	entry: Entry,
	args: readonly EntryArg[],
): TextNode | undefined {
	if (entry.kind !== "value" || !entry.source.trimStart().startsWith("["))
		return undefined;
	const file = ts.createSourceFile(
		"entry.ts",
		`(${entry.source})`,
		ts.ScriptTarget.Latest,
		true,
	);
	const statement = file.statements[0];
	const list =
		statement &&
		ts.isExpressionStatement(statement) &&
		ts.isParenthesizedExpression(statement.expression) &&
		ts.isArrayLiteralExpression(statement.expression.expression)
			? statement.expression.expression
			: undefined;
	if (!list) return undefined;
	const nodes: TextNode[] = [];
	list.elements.forEach((_, i) => {
		if (i) nodes.push({ k: "str", s: "\n" });
		nodes.push({ ...entryNode(entry.key, args), items: [i] });
	});
	return { k: "seq", nodes };
}
