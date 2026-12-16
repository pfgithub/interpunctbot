// scripts/strings/rewrite.mts: writing a string's new text back into the code.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { extract } from "../../../scripts/strings/extract.mts";
import { rewrite } from "../../../scripts/strings/rewrite.mts";

let root: string;
const FILE = "src/bot/features/x/a.ts";
beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "interpunct-rewrite-"));
	fs.mkdirSync(path.join(root, path.dirname(FILE)), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function edit(code: string, text: string, to: string): string {
	fs.writeFileSync(path.join(root, FILE), code);
	const e = extract({ root }).find((x) => x.text === text)!;
	rewrite(root, e, to);
	return fs.readFileSync(path.join(root, FILE), "utf8");
}

test("a string keeps its quotes, escaped as needed", () => {
	expect(
		edit(`fail("Try again.");`, "Try again.", 'Say "again"\nplease.'),
	).toBe(String.raw`fail("Say \"again\"\nplease.");`);
	expect(edit(`fail('Try again.');`, "Try again.", "It's fine.")).toBe(
		String.raw`fail('It\'s fine.');`,
	);
});

test("a template keeps its values in order, and its newlines as written", () => {
	expect(
		edit(
			"reply(markup`Only ${a} can ${b}.`);",
			"Only {} can {}.",
			"{} is for {} only.",
		),
	).toBe("reply(markup`${a} is for ${b} only.`);");
	expect(edit("fail(`a ${x}\nb`);", "a {}\nb", "c ${y} `d`\n{}")).toBe(
		"fail(`c \\${y} \\`d\\`\n${x}`);",
	);
});

test("a template's text must keep one {} per value", () => {
	fs.writeFileSync(path.join(root, FILE), "fail(`Hi ${name}.`);");
	const e = extract({ root })[0]!;
	expect(() => rewrite(root, e, "Hi.")).toThrow(/needs 1 \{\}.*name/);
	expect(fs.readFileSync(path.join(root, FILE), "utf8")).toBe(
		"fail(`Hi ${name}.`);",
	);
});

test("every place of the string changes; a file changed since is refused", () => {
	fs.writeFileSync(
		path.join(root, FILE),
		'fail("Same.");\nreply(raw("Same."));\n',
	);
	const e = extract({ root })[0]!;
	rewrite(root, e, "Changed.");
	expect(fs.readFileSync(path.join(root, FILE), "utf8")).toBe(
		'fail("Changed.");\nreply(raw("Changed."));\n',
	);
	expect(() => rewrite(root, e, "Again.")).toThrow(/changed while/);
});
