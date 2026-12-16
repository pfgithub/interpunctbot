// ping, also /ping: Pong!, to check inter·punct answers. pong, a hidden text joke: Ping!, or
// one time in ten a miss.

import { command, reply, type Ctx, funOn } from "../../framework";

export const ping = command({
	name: "ping",
	docs: {
		path: "/help/fun/ping",
		description: (t) => t.fun.ping.description,
		examples: (t) => t.fun.ping.examples,
	},
	args: {},
	requires: funOn,
	run: (ctx) => reply(ctx.t.fun.ping.pong),
});

export const pong = command({
	name: "pong",
	slash: false,
	docs: {
		path: "/help/fun/pong",
		description: (t) => t.fun.pong.description,
		extendedDescription: (t) => t.fun.pong.extendedDescription,
		examples: (t) => t.fun.pong.examples,
	},
	args: {},
	requires: funOn,
	// one time in ten (by ctx.random) a miss
	run: (ctx: Ctx) =>
		reply(ctx.random() > 0.9 ? ctx.t.fun.pong.miss : ctx.t.fun.pong.ping),
});
