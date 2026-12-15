// Spoiler games: find the needle among the haystacks, pop the bubble wrap.

import { command, raw, reply, type Requires } from "../../framework";

const fun: Requires = { fun: true };

export const needle = command({
	name: "needle",
	slash: false,
	docs: {
		path: "/help/fun/needle",
		usage: "needle",
		description:
			"Find the one needle hidden among the spoiler-tagged haystacks.",
		extendedDescription:
			"Open the spoilers until you find the one that shows \\|\\|\\|\\|\\|.",
		examples: [
			{
				in: "needle",
				out: "Find the needle (\\|): (then 190 spoilers, one of them the needle)",
			},
		],
	},
	args: {},
	requires: fun,
	run(ctx) {
		const size = 190;
		const item = Math.floor(ctx.random() * size);
		return reply(
			raw(
				"Find the needle (|):\n" +
					Array.from({ length: size }, (_, i) =>
						i === item ? "|||||" : "|| ||",
					).join(""),
			),
		);
	},
});

export const bubblewrap = command({
	name: "bubblewrap",
	slash: false,
	docs: {
		path: "/help/fun/bubblewrap",
		usage: "bubblewrap",
		description: "Post a sheet of bubble wrap to pop by opening spoilers.",
		extendedDescription: "One of the 80 bubbles says Pöp.",
		examples: [
			{
				in: "bubblewrap",
				out: "10 rows of Pop spoilers to open",
			},
		],
	},
	args: {},
	requires: fun,
	run(ctx) {
		const w = 8;
		const h = 10;
		const cx = Math.floor(ctx.random() * w);
		const cy = Math.floor(ctx.random() * h);
		const rows = Array.from({ length: h }, (_, y) =>
			Array.from({ length: w }, (_, x) =>
				x === cx && y === cy ? "||Pöp||" : "||Pop||",
			).join(" "),
		);
		return reply(raw("​\n" + rows.join("\n")));
	},
});
