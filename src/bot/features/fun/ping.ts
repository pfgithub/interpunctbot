// ping and pong: an answer, or one time in ten a miss. ping is also /ping.

import { command, raw, reply, type Requires } from "../../framework";

const fun: Requires = { fun: true };

/** The answer, or one time in ten a miss. */
const hit = (answer: string) =>
	reply(raw(Math.random() > 0.9 ? "\\*misses\\*" : answer));

export const ping = command({
	name: "ping",
	docs: {
		path: "/help/fun/ping",
		usage: "ping",
		description:
			"Check that inter·punct is answering; it replies with Pong.",
		extendedDescription: "One time in ten it misses instead.",
		examples: [{ in: "ping", out: "Pong!" }],
	},
	args: {},
	requires: fun,
	run: () => hit("Pong!"),
});

export const pong = command({
	name: "pong",
	slash: false,
	docs: {
		path: "/help/fun/pong",
		usage: "pong",
		description: "Reply Ping!, the other way around from ping.",
		extendedDescription: "One time in ten it misses instead.",
		examples: [{ in: "pong", out: "Ping!" }],
	},
	args: {},
	requires: fun,
	run: () => hit("Ping!"),
});
