// Commands for checking that the bot answers (the ones that only show a marker or crash are
// fun), and the bot owner's commands.

import { statePath } from "../../../paths";
import { arg, command, defer, fail, none, raw, reply } from "../../framework";
import { writeRestartMarker } from "./restart";
import { setAutodeleteLimit } from "./storage";
import { emoji } from "../../framework";

/** The test commands are fun: a server that turned fun off doesn't get them. */
const funOn = { fun: true } as const;

/** owner and debug commands: help in Discord only */
const docs = (path: string, usage: string, description: string) => ({
	path,
	usage,
	description,
	examples: [],
	hidden: true as const,
});

const test = command({
	name: "test",
	docs: {
		path: "/help/test/test",
		usage: "test",
		description:
			"Check that inter·punct is online and can reply. Works in DMs too.",
		examples: [
			{
				in: "test",
				out: "{Emoji|success} it works! This is the default webpage for this web server.",
			},
		],
	},
	args: {},
	run: () =>
		reply(
			raw("it works! This is the default webpage for this web server."),
			{ tone: "success" },
		),
});

const success = command({
	name: "success",
	slash: false,
	docs: docs(
		"/help/test/success",
		"success",
		"{Emoji|success} succeed. Note that success may return failure if it is passed any arguments.",
	),
	args: {},
	requires: funOn,
	run: () => reply(raw("success"), { tone: "success" }),
});

const error = command({
	name: "error",
	slash: false,
	docs: docs("/help/test/error", "error", "{Emoji|failure} Error :("),
	args: {},
	requires: funOn,
	run: () => fail("failure"),
});

const warn = command({
	name: "warn",
	slash: false,
	docs: docs("/help/test/warn", "warn", "{Emoji|warning} warn :("),
	args: {},
	requires: funOn,
	run: () => reply(raw("warning"), { tone: "warning" }),
});

const warnEventually = command({
	name: "warn eventually",
	slash: false,
	docs: docs(
		"/help/test/warn/eventually",
		"warn eventually",
		"{Emoji|warning} warn :(",
	),
	args: {},
	requires: funOn,
	run: () =>
		defer("public", async () => {
			await new Promise((r) => setTimeout(r, 5000));
			return reply(raw("warning"), { tone: "warning" });
		}),
});

const crash = command({
	name: "crash",
	slash: false,
	docs: {
		path: "/help/test/crash",
		usage: "crash",
		description: "Crash the bot",
		examples: [],
		hidden: true,
	},
	args: {},
	requires: funOn,
	run: () => {
		throw new Error("Crash command used");
	},
});

const restart = command({
	name: "restart",
	slash: false,
	docs: docs("/help/owner/restart", "restart", "restart the shard"),
	args: {},
	requires: { runner: ["bot_owner"] },
	async run(ctx) {
		const msg = await ctx.discord.send(ctx.channelId, {
			text: raw(emoji("loading") + " Restarting..."),
		});
		await writeRestartMarker(statePath(".restarting"), {
			channel: ctx.channelId,
			message: msg.id,
			at: ctx.now(),
		});
		// the shutdown systemd would do (src/bot/app.ts): stop claiming timed events and
		// write the usage counters, then exit; the launcher starts the process again
		process.kill(process.pid, "SIGTERM");
		return none; // the Restarting... message is the answer
	},
});

const setautodeletelimit = command({
	name: "setautodeletelimit",
	slash: false,
	docs: docs(
		"/help/owner/setautodeletelimit",
		"setautodeletelimit [guild_id] [new_limit]",
		"setautodeletelimit",
	),
	args: {
		guild: arg.word({ description: "The server's id" }),
		limit: arg.number({ description: "The new limit" }),
	},
	requires: { runner: ["bot_owner"] },
	async run(_ctx, { guild, limit }) {
		const { old } = await setAutodeleteLimit(guild, limit);
		return reply(
			raw(
				`Autodelete limit for [${guild}] updated from [${old}] to [${limit}]`,
			),
			{ tone: "success" },
		);
	},
});

export const debugCommands = [
	test,
	success,
	error,
	warn,
	warnEventually,
	crash,
	restart,
	setautodeletelimit,
];
