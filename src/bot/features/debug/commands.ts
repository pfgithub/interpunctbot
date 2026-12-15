// Commands for checking that the bot answers (the ones that only show a marker or crash are
// fun), and the bot owner's commands.

import {
	arg,
	command,
	defer,
	emoji,
	fail,
	noAnswer,
	raw,
	reply,
} from "../../framework";
import { sleep } from "../../../lib/sleep";
import { isSnowflake, type GuildId } from "../../../lib/snowflake";
import { hiddenDocs } from "../../framework/hidden-docs";
import { restartMarkerPath, writeRestartMarker } from "./restart";
import { saveAutodeleteLimit } from "./storage";

/** The test commands are fun: a server that turned fun off doesn't get them. */
const funOn = { fun: true } as const;

const test = command({
	name: "test",
	docs: {
		path: "/help/test/test",
		description:
			"Check that inter·punct is online and can reply. Works in DMs too.",
		examples: ["test"],
	},
	args: {},
	run: () => reply(raw("I'm online and can reply."), { tone: "success" }),
});

const success = command({
	name: "success",
	slash: false,
	docs: hiddenDocs(
		"/help/test/success",
		"{Emoji|success} succeed. Note that success may return failure if it is passed any arguments.",
	),
	args: {},
	requires: funOn,
	run: () => reply(raw("success"), { tone: "success" }),
});

const error = command({
	name: "error",
	slash: false,
	docs: hiddenDocs("/help/test/error", "{Emoji|failure} Error :("),
	args: {},
	requires: funOn,
	run: () => fail("failure"),
});

const warn = command({
	name: "warn",
	slash: false,
	docs: hiddenDocs("/help/test/warn", "{Emoji|warning} warn :("),
	args: {},
	requires: funOn,
	run: () => reply(raw("warning"), { tone: "warning" }),
});

const warnEventually = command({
	name: "warn eventually",
	slash: false,
	docs: hiddenDocs("/help/test/warn/eventually", "{Emoji|warning} warn :("),
	args: {},
	requires: funOn,
	run: () =>
		defer("public", async () => {
			await sleep(5000);
			return reply(raw("warning"), { tone: "warning" });
		}),
});

const crash = command({
	name: "crash",
	slash: false,
	docs: hiddenDocs("/help/test/crash", "Crash the bot"),
	args: {},
	requires: funOn,
	run: () => {
		throw new Error("Crash command used");
	},
});

const restart = command({
	name: "restart",
	slash: false,
	docs: hiddenDocs(
		"/help/owner/restart",
		"Restart this bot process; the launcher starts it again.",
	),
	args: {},
	requires: { runner: ["bot_owner"] },
	async run(ctx) {
		const msg = await ctx.discord.send(ctx.channelId, {
			text: raw(emoji("loading") + " Restarting..."),
		});
		await writeRestartMarker(restartMarkerPath(), {
			channelId: ctx.channelId,
			messageId: msg.id,
			atMs: ctx.now(),
		});
		// the shutdown systemd would do (src/bot/app.ts): stop claiming timed events and
		// write the usage counters, then exit; the launcher starts the process again
		process.kill(process.pid, "SIGTERM");
		return noAnswer; // the Restarting... message is the answer
	},
});

const setautodeletelimit = command({
	name: "setautodeletelimit",
	slash: false,
	docs: {
		...hiddenDocs("/help/owner/setautodeletelimit", "setautodeletelimit"),
		args: { guild: "server id", limit: "new limit" },
	},
	args: {
		guild: arg.refine(arg.word({ description: "The server's id" }), {
			parse: (id) => (isSnowflake(id) ? (id as GuildId) : undefined),
			error: "That isn't a server id.",
		}),
		limit: arg.refine(
			arg.number({ description: "The new limit", integer: true }),
			{
				// 1 or more: a stored 0 reads as unset (the default), as it has since 2020, and
				// rows may hold one set that way
				parse: (n) => (Number.isInteger(n) && n >= 1 ? n : undefined),
				error: "The limit must be a whole number, 1 or more.",
			},
		),
	},
	requires: { runner: ["bot_owner"] },
	async run(_ctx, { guild, limit }) {
		const { old } = await saveAutodeleteLimit(guild, limit);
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
