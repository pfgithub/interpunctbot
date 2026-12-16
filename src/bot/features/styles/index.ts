// `ip!styles`: posts one sample of every message feature the bot uses or plans to use, so
// the owner, running a test bot in a real server, can compare Discord's own styling with
// the demo's (demo/ui) and copy it. A hidden text command in the fun category: no slash
// command, not on the website, and off when fun is turned off. demo/README.md ("Matching
// Discord's styling") has the capture guide.

import {
	arg,
	callOf,
	command,
	type Command,
	type Feature,
	defer,
	fail,
	fixedText,
	joinText,
	reply,
	type GuildCtx,
	type Plain,
} from "../../framework";
import { nullProto, keysOf } from "../../../lib/safekeys";
import { samplesRequire, type Topic } from "./topic";
import { buttonsTopic } from "./components";
import { embedsTopic } from "./embeds";
import { ERRORS, errorSample } from "./errors";
import { errorsPanel, errorsTopic } from "./errors-panel";
import { gamesTopic } from "./games";
import { interactionsPanel, interactionsTopic } from "./interactions";
import { layoutsTopic } from "./layouts";
import { repliesTopic } from "./replies";
import { sampleRoute } from "./route";
import { markdownTopic, mentionsTopic } from "./text";
import { plainOf } from "../../framework";

/** In the order the list shows them. */
const TOPICS = {
	markdown: markdownTopic,
	mentions: mentionsTopic,
	replies: repliesTopic,
	embeds: embedsTopic,
	buttons: buttonsTopic,
	layouts: layoutsTopic,
	interactions: interactionsTopic,
	games: gamesTopic,
	errors: errorsTopic,
} satisfies { [name: string]: Topic };

/** The topics' and errors' names as slash choices: the words typed, the same in every language. */
function names<T extends string>(all: readonly T[]): { [n in T]: Plain } {
	const out = nullProto<{ [n in T]: Plain }>();
	for (const n of all) out[n] = fixedText(n);
	return out;
}

async function list(ctx: GuildCtx) {
	const t = ctx.t.styles.command;
	const lines = await Promise.all(
		Object.entries(TOPICS).map(async ([name, topic]) =>
			t.listLine(
				await callOf(ctx, stylesCommand, { topic: name }),
				plainOf(topic.summary(ctx.t)),
			),
		),
	);
	return reply(joinText([t.listHeading, ...lines], "\n"));
}

const stylesCommand: Command = command({
	name: "styles",
	slash: false,
	docs: {
		path: "/help/fun/styles",
		description: (t) => t.styles.command.description,
		extendedDescription: (t) => t.styles.command.extendedDescription,
		hidden: true,
		examples: (t) => t.styles.command.examples,
	},
	args: {
		topic: arg.optional(
			arg.oneOf({
				description: (t) => t.styles.command.args.topic,
				values: names(keysOf(TOPICS)),
			}),
		),
		error: arg.optional(
			arg.oneOf({
				description: (t) => t.styles.command.args.error,
				values: names(ERRORS),
			}),
		),
	},
	requires: samplesRequire,
	run(ctx, { topic, error }) {
		if (!topic) return list(ctx);
		if (error) {
			if (topic !== "errors")
				return fail(ctx.t.styles.command.onlyErrorsTakesKind);
			return errorSample(ctx, error);
		}
		// typing while the samples are posted; the topic's own answer comes last
		return defer("public", () => TOPICS[topic].post(ctx));
	},
});

export const styles: Feature = {
	name: "styles",
	commands: [stylesCommand],
	routes: [sampleRoute],
	elements: [interactionsPanel, errorsPanel],
};
export { en as stringsEn } from "./strings.en";
