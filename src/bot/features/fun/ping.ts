// ping, also /ping: Pong!, to check inter·punct answers. pong, a hidden text joke: Ping!, or
// one time in ten a miss.

import { command, raw, reply, type Ctx } from "../../framework";
import { fun } from "./requires";

export const ping = command({
	name: "ping",
	docs: {
		path: "/help/fun/ping",
		description:
			"Check that inter·punct is answering; it replies with Pong.",
		examples: ["ping"],
	},
	args: {},
	requires: fun,
	run: () => reply(raw("Pong!")),
});

export const pong = command({
	name: "pong",
	slash: false,
	docs: {
		path: "/help/fun/pong",
		description: "Reply Ping!, the other way around from ping.",
		extendedDescription: "One time in ten it misses instead.",
		examples: ["pong"],
	},
	args: {},
	requires: fun,
	// one time in ten (by ctx.random) a miss
	run: (ctx: Ctx) =>
		reply(raw(ctx.random() > 0.9 ? "\\*misses\\*" : "Ping!")),
});
