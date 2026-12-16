// Fixture for tests/unit/eslint-rules/no-proto-key-lookup.test.ts. Lines ending in
// "// flagged" must be reported by local/no-proto-key-lookup; no others may be.
import { nullProto, ownGet } from "../../src/lib/safekeys";
import type { RoleId } from "../../src/lib/snowflake";

type Entry = { reply: string };
const commands: { [name: string]: Entry } = {};
const record: Record<string, number> = {};
const nullCommands: { [name: string]: Entry } = nullProto();
const created: { [name: string]: Entry } = Object.create(null);
const map = new Map<string, Entry>();
const list: string[] = [];
const fixed = { a: 1, b: 2 };
type Tagged = string & { readonly tag: true };

export function lookups(
	userText: string,
	user: { id: string },
	which: "a" | "b",
	n: number,
	role: RoleId,
	tagged: Tagged,
): unknown[] {
	const out: unknown[] = [];
	out.push(commands[userText]); // flagged
	out.push(record[userText.toLowerCase()]); // flagged
	out.push(commands[`${userText}!`]); // flagged
	if (commands[userText]) out.push(1); // flagged
	record[userText]! += 1; // flagged
	record[userText] ||= 1; // flagged
	out.push(record[tagged]); // flagged

	// not flagged
	commands[userText] = { reply: "" }; // plain write
	delete commands[userText];
	out.push(nullCommands[userText]); // null-prototype initializer
	out.push(created[userText]);
	out.push(map.get(userText));
	out.push(list[n]);
	out.push(fixed[which]); // closed set of keys
	out.push(record[user.id]); // snowflake
	out.push(record[role]); // a branded id: a snowflake
	out.push(ownGet(commands, userText));
	return out;
}
