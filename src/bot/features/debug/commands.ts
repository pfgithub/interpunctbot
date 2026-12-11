// Commands for checking that the bot answers, and the bot owner's commands.

import { statePath } from "../../../paths";
import { arg, command, defer, fail, raw, reply } from "../../framework";
import { writeRestartMarker } from "./restart";
import { setAutodeleteLimit } from "./storage";

const docs = (path: string, usage: string, description: string) => ({
	path,
	usage,
	description,
	examples: [],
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
	run: () => reply(raw("success"), { tone: "success" }),
});

const error = command({
	name: "error",
	slash: false,
	docs: docs("/help/test/error", "error", "{Emoji|failure} Error :("),
	args: {},
	run: () => fail("failure"),
});

const warn = command({
	name: "warn",
	slash: false,
	docs: docs("/help/test/warn", "warn", "{Emoji|warning} warn :("),
	args: {},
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
		examples: [
			{
				in: `ip!crash`,
				out: `@you, {Emoji|failure} An internal error occured while running this command. Error code: {Code|8oywx5uxsi}`,
			},
		],
	},
	args: {},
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
			text: raw("<a:loading:682804438783492139> Restarting..."),
		});
		await writeRestartMarker(statePath(".restarting"), {
			channel: ctx.channelId,
			message: msg.id,
			at: ctx.now(),
		});
		process.exit(0);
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
