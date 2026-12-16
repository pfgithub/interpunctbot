// The fake Discord sees the pings a bot message would make (effectivePings), in its content
// and in the text displays of a components v2 layout, by the same allowed_mentions rules.

import { describe, expect, it } from "vitest";
import { effectivePings } from "../../../../sim/fake-discord";

const v2 = (text: string) => [
	{ type: 17, components: [{ type: 10, content: text }] },
];

describe("effectivePings", () => {
	it("finds a role ping in the content", () => {
		expect(effectivePings({ content: "hi <@&5>" })).toEqual(["<@&5>"]);
	});

	it("finds a role ping in a v2 text display", () => {
		expect(
			effectivePings({ flags: 1 << 15, components: v2("hi <@&5>") }),
		).toEqual(["<@&5>"]);
	});

	it("applies allowed_mentions to a v2 text display", () => {
		const components = v2("@everyone <@&5> <@&6>");
		expect(
			effectivePings({ components, allowed_mentions: { parse: [] } }),
		).toEqual([]);
		expect(
			effectivePings({
				components,
				allowed_mentions: { parse: ["everyone"], roles: ["6"] },
			}),
		).toEqual(["@everyone", "<@&6>"]);
	});
});
