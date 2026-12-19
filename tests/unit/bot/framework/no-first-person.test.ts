// The bot never refers to itself as "I" (plans/docs-style.md Voice, plans/ux-style.md rule
// 12): it names itself inter·punct, or leaves itself out. Every English catalog is checked.

import { existsSync, readFileSync, readdirSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../../../../src/bot");

function catalogs(): string[] {
	const features = path.join(SRC, "features");
	return [
		path.join(SRC, "framework/strings.en.ts"),
		...readdirSync(features)
			.map((f) => path.join(features, f, "strings.en.ts"))
			.filter((file) => existsSync(file)),
	];
}

// a word on its own (after a space, a quote, or a \n in the source), not part of a name
// like inspirobot.me or code like m.me or { me: }
const FIRST_PERSON =
	/(?:(?<![.\w'])|(?<=\\n))(I|I'm|I'll|I've|I'd|me|my|Me|My|myself)(?![\w':])/;

/**
 * Names of commands in the member's own voice, as Discord's menus word them ("Remind me
 * about this" is what the member asks for): not the bot speaking.
 */
const MEMBER_VOICE = ["Remind me about this"];

describe("catalogs", () => {
	it("never have the bot say I, me or my", () => {
		const found: string[] = [];
		for (const file of catalogs())
			readFileSync(file, "utf-8")
				.split("\n")
				.forEach((line, i) => {
					// comments and code aren't what the bot says
					if (/^\s*(\/\/|\*|\/\*\*)/.test(line)) return;
					const said = MEMBER_VOICE.reduce(
						(l, name) => l.replaceAll(name, ""),
						line,
					);
					if (FIRST_PERSON.test(said))
						found.push(
							`${path.relative(SRC, file)}:${i + 1}: ${line.trim()}`,
						);
				});
		expect(found).toEqual([]);
	});
});
