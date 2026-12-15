// Spoiler games: find the needle among the haystacks, pop the bubble wrap.

import { command, raw, reply } from "../../framework";
import { fun } from "./requires";

/** How many haystacks hide the needle. */
const HAYSTACKS = 190;
/** The bubble wrap's width and height, in bubbles. */
const BUBBLE_WRAP = [8, 10] as const;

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
		const needleAt = Math.floor(ctx.random() * HAYSTACKS);
		return reply(
			raw(
				"Find the needle (|):\n" +
					Array.from({ length: HAYSTACKS }, (_, i) =>
						i === needleAt ? "|||||" : "|| ||",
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
		const [w, h] = BUBBLE_WRAP;
		const popX = Math.floor(ctx.random() * w);
		const popY = Math.floor(ctx.random() * h);
		const rows = Array.from({ length: h }, (_, y) =>
			Array.from({ length: w }, (_, x) =>
				x === popX && y === popY ? "||Pöp||" : "||Pop||",
			).join(" "),
		);
		return reply(raw("​\n" + rows.join("\n")));
	},
});
