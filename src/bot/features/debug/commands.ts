// Commands for checking that the bot answers (the ones that only show a marker or crash are
// fun), and the bot owner's commands.

import {
	funOn,
	command,
	defer,
	emoji,
	fail,
	noAnswer,
	raw,
	reply,
	hiddenDocs,
} from "../../framework";
import { sleep } from "../../../lib/sleep";
import { restartMarkerPath, writeRestartMarker } from "./restart";
import { channelCheck } from "./channel-check";

/** The test commands are fun: a server that turned fun off doesn't get them. */

const test = command({
	name: "test",
	docs: {
		path: "/help/test/test",
		description:
			"Check that inter·punct is online, and which permissions it lacks in this channel.",
		extendedDescription:
			"In a server, it lists the permissions {Interpunct} doesn't have in the channel that some commands need. It works in DMs too.",
		examples: ["test"],
	},
	args: {},
	run(ctx) {
		const missing = channelCheck(ctx);
		return missing
			? reply(raw(`I'm online and can reply here.\n${missing}`), {
					tone: "warning",
				})
			: reply(raw("I'm online and can reply."), { tone: "success" });
	},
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

export const debugCommands = [
	test,
	success,
	error,
	warn,
	warnEventually,
	crash,
	restart,
];
