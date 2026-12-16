// Spoiler games: find the needle among the haystacks, pop the bubble wrap. Spoilers next to
// each other are separated as minesweeper's squares are (SQUARE_GAP).

import { command, reply, funOn } from "../../framework";
import { SQUARE_GAP } from "./minesweeper-board";

/** How many haystacks hide the needle. */
const HAYSTACKS = 190;
/** The bubble wrap's width and height, in bubbles. */
const BUBBLE_WRAP = [8, 10] as const;

export const needle = command({
	name: "needle",
	slash: false,
	docs: {
		path: "/help/fun/needle",
		description: (t) => t.fun.needle.description,
		extendedDescription: (t) => t.fun.needle.extendedDescription,
		examples: (t) => t.fun.needle.examples,
	},
	args: {},
	requires: funOn,
	run(ctx) {
		const needleAt = Math.floor(ctx.random() * HAYSTACKS);
		return reply(ctx.t.fun.needle.field(needleAt, HAYSTACKS, SQUARE_GAP));
	},
});

export const bubblewrap = command({
	name: "bubblewrap",
	slash: false,
	docs: {
		path: "/help/fun/bubblewrap",
		description: (t) => t.fun.bubblewrap.description,
		extendedDescription: (t) => t.fun.bubblewrap.extendedDescription,
		examples: (t) => t.fun.bubblewrap.examples,
	},
	args: {},
	requires: funOn,
	run(ctx) {
		const [w, h] = BUBBLE_WRAP;
		const popX = Math.floor(ctx.random() * w);
		const popY = Math.floor(ctx.random() * h);
		return reply(ctx.t.fun.bubblewrap.sheet(w, h, { x: popX, y: popY }));
	},
});
