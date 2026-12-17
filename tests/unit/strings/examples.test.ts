// scripts/strings/usage.mts and examples.mts: where the code uses each entry, and the
// made-up examples of the strings no test sent, on the surface each shows on.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { afterEach, expect, test } from "vitest";
import { readCatalog } from "../../../scripts/strings/catalog.mts";
import {
	argsFor,
	exampleContexts,
	surfaceOf,
} from "../../../scripts/strings/examples.mts";
import { readUsages, usesOf } from "../../../scripts/strings/usage.mts";
import { catalogRepo } from "./fixture.ts";

let root = "";
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const STRINGS = `
type Redone = "changed" | "kept";
export const en = defineCatalog({
	audit: { closed: "Ticket closed" },
	auditReason: (done: string, by: { id: string; name?: string }): Plain =>
		plain\`\${done} by \${by.name ?? by.id}\`,
	saved: (channel: Text, redone: Redone) =>
		redone === "changed" ? md\`Saved in \${channel}: changed\` : md\`Saved in \${channel}\`,
	count: (n: number) => plural(n, { one: plain\`\${n} rule\`, other: plain\`\${n} rules\` }),
	activity: (servers: number): Plain => plain\`ip!help on \${servers} servers\`,
	open: "Open",
	reasons: { full: "the board is full" },
	tie: (reason: Plain | string) => md\`It's a tie: \${reason}.\`,
});
`;

const CODE = `
export function close(t: Catalog, guild: Guild) {
	return guild.ban("1", plainOf(t.x.auditReason(plainOf(t.x.audit.closed), by)));
}
export function row(ctx: Ctx) {
	const s = ctx.t.x;
	return { type: 2, label: s.open };
}
export function over(t: Catalog, known: "full") {
	return t.x.tie(t.x.reasons[known]);
}
`;

function repo(): {
	entries: ReturnType<typeof readCatalog>;
	file: ts.SourceFile;
} {
	root = catalogRepo(STRINGS);
	fs.writeFileSync(path.join(root, "src/bot/features/x/code.ts"), CODE);
	const entries = readCatalog({ root });
	const file = ts.createSourceFile(
		"strings.en.ts",
		STRINGS,
		ts.ScriptTarget.Latest,
		true,
	);
	return { entries, file };
}

test("the code's uses: a field, an argument of another entry, a call, through an alias and an index", () => {
	const { entries } = repo();
	const usages = readUsages(
		root,
		entries.map((e) => e.key),
	);
	const strip = (key: string) =>
		usesOf(usages, key).map(({ file: _f, ...u }) => u);
	expect(strip("x.audit.closed")).toEqual([
		{ argOf: "x.auditReason", index: 0 },
	]);
	expect(strip("x.auditReason")).toEqual([{ call: "ban" }]);
	expect(strip("x.open")).toEqual([{ slot: "label" }]);
	// `reasons[known]`: the keys under it take its use
	expect(strip("x.reasons.full")).toEqual([{ argOf: "x.tie", index: 0 }]);
});

test("made-up arguments: by type and name, each other branch an example of its own", () => {
	const { entries, file } = repo();
	const of = (key: string) =>
		argsFor(
			entries.find((e) => e.key === key)!,
			file,
		).map((a) => a.label);
	expect(of("x.saved")).toEqual([
		'channel = #general, redone = "changed"',
		'channel = #general, redone = "kept"',
	]);
	expect(of("x.count")).toEqual(["n = 1", "n = 3"]);
	expect(of("x.activity")).toEqual(["servers = 1234"]);
	expect(of("x.open")).toEqual([""]);
});

test("the surface: the bot's status, the audit log, a button, a help page, a slash command", () => {
	expect(surfaceOf("framework.activity", [])).toBe("presence");
	expect(surfaceOf("x.auditReason", [{ call: "ban", file: "a.ts" }])).toBe(
		"audit",
	);
	expect(surfaceOf("x.open", [{ slot: "label", file: "a.ts" }])).toBe(
		"button",
	);
	expect(surfaceOf("x.cmd.examples", [])).toBe("help");
	expect(surfaceOf("x.cmd.description", [])).toBe("command");
	expect(surfaceOf("x.cmd.oops", [{ call: "fail", file: "a.ts" }])).toBe(
		"error",
	);
	expect(surfaceOf("x.cmd.done", [])).toBe("message");
});

test("an entry given to another shows in it; the rest on their own surface", () => {
	const { entries, file } = repo();
	const usages = readUsages(
		root,
		entries.map((e) => e.key),
	);
	const contexts = exampleContexts(
		{
			catalog: entries,
			files: new Map([[entries[0]!.location.file, file]]),
			usages,
			recorded: [],
			byKey: new Map(),
		},
		["x.audit.closed", "x.open"],
	);
	expect(
		contexts.map((c) => ({
			kind: c.kind,
			example: c.example,
			trees: c.trees.map((t) => t.path),
		})),
	).toEqual([
		{ kind: "audit", example: true, trees: [["reason"]] },
		{
			kind: "message",
			example: true,
			trees: [["components", 0, "components", 0, "label"]],
		},
	]);
	// the audit reason is auditReason's, with the closed text as its first argument
	const tree = contexts[0]!.trees[0]!.tree;
	expect(tree).toMatchObject({
		k: "entry",
		key: "x.auditReason",
		args: [
			{ plain: { k: "entry", key: "x.audit.closed" } },
			expect.anything(),
		],
	});
});
