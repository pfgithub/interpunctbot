// Commands for checking that the bot answers (the ones that only show a marker or crash are
// fun), and the bot owner's commands.

import {
	funOn,
	command,
	defer,
	emoji,
	fail,
	noAnswer,
	reply,
	hiddenDocs,
	userMarkdown,
} from "../../framework";
import { sleep } from "../../../lib/sleep";
import { restartMarkerPath, writeRestartMarker } from "./restart";
import { channelCheck } from "./channel-check";

/** The test commands are fun: a server that turned fun off doesn't get them. */

// text only: /ping is its slash form's place
const test = command({
	name: "test",
	slash: false,
	docs: {
		path: "/help/test/test",
		description: (t) => t.debug.test.description,
		extendedDescription: (t) => t.debug.test.extendedDescription,
		examples: (t) => t.debug.test.examples,
	},
	args: {},
	run(ctx) {
		const missing = channelCheck(ctx);
		return missing
			? reply(ctx.t.debug.test.onlineHere(missing), {
					tone: "warning",
				})
			: reply(ctx.t.debug.test.online, { tone: "success" });
	},
});

const success = command({
	name: "success",
	slash: false,
	docs: hiddenDocs(
		"/help/test/success",
		(t) => t.debug.samples.successDescription,
	),
	args: {},
	requires: funOn,
	run: (ctx) => reply(ctx.t.debug.samples.success, { tone: "success" }),
});

const error = command({
	name: "error",
	slash: false,
	docs: hiddenDocs(
		"/help/test/error",
		(t) => t.debug.samples.errorDescription,
	),
	args: {},
	requires: funOn,
	run: (ctx) => fail(ctx.t.debug.samples.failure),
});

const warn = command({
	name: "warn",
	slash: false,
	docs: hiddenDocs("/help/test/warn", (t) => t.debug.samples.warnDescription),
	args: {},
	requires: funOn,
	run: (ctx) => reply(ctx.t.debug.samples.warning, { tone: "warning" }),
});

const warnEventually = command({
	name: "warn eventually",
	slash: false,
	docs: hiddenDocs(
		"/help/test/warn/eventually",
		(t) => t.debug.samples.warnDescription,
	),
	args: {},
	requires: funOn,
	run: (ctx) =>
		defer("public", async () => {
			await sleep(5000);
			return reply(ctx.t.debug.samples.warning, { tone: "warning" });
		}),
});

const crash = command({
	name: "crash",
	slash: false,
	docs: hiddenDocs(
		"/help/test/crash",
		(t) => t.debug.samples.crashDescription,
	),
	args: {},
	requires: funOn,
	run: () => {
		throw new Error("Crash command used");
	},
});

const restart = command({
	name: "restart",
	slash: false,
	docs: hiddenDocs("/help/owner/restart", (t) => t.debug.restart.description),
	args: {},
	requires: { runner: ["bot_owner"] },
	async run(ctx) {
		const msg = await ctx.discord.send(ctx.channelId, {
			// the bot's own emoji, as markdown
			text: ctx.t.debug.restart.restarting(
				userMarkdown(emoji("loading")),
			),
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
