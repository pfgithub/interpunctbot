// Snapshots show a Text as `Text { markdown, pings }` and a Plain as its text: what they
// render to, not their trees (src/bot/framework/text-tree.ts).

import { expect } from "vitest";
import { markdownOf, Text } from "../../../src/bot/framework/markup";
import { Plain, plainOf } from "../../../src/bot/framework/i18n";

expect.addSnapshotSerializer({
	test: (value: unknown) => value instanceof Text || value instanceof Plain,
	serialize(value: Text | Plain, config, indentation, depth, refs, printer) {
		if (value instanceof Plain)
			return printer(plainOf(value), config, indentation, depth, refs);
		return (
			"Text " +
			printer(
				{ markdown: markdownOf(value), pings: value.pings },
				config,
				indentation,
				depth,
				refs,
			)
		);
	},
});
