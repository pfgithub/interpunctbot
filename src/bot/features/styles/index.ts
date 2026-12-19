// `ip!styles`: samples of every message feature the bot uses or plans to use, so the
// owner, running a test bot in a real server, can compare Discord's own styling with the
// demo's (demo/ui) and copy it. Each command posts one sample (`ip!styles embeds 2`), so
// none posts a burst of messages; a topic alone lists its samples' commands. A hidden text command in the fun category: no slash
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
import { sampleLabel, samplesRequire, type Topic } from "./topic";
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

type TopicName = keyof typeof TOPICS;

/** A topic's samples, each with the command that posts it. */
async function listSamples(ctx: GuildCtx, name: TopicName) {
	const t = ctx.t.styles.command;
	const lines = await Promise.all(
		TOPICS[name].samples(ctx.t).map(async (sample, i) =>
			t.listLine(
				await callOf(ctx, stylesCommand, {
					topic: name,
					sample: String(i + 1),
				}),
				sample.what,
			),
		),
	);
	return reply(joinText([t.samplesHeading(name), ...lines], "\n"));
}

/** Posts the topic's sample `n` (from 1), labelled for everyone in the channel. */
function postOne(ctx: GuildCtx, name: TopicName, n: number) {
	const sample = TOPICS[name].samples(ctx.guildT)[n - 1]!;
	// typing while it's posted; the sample's own answer comes last
	return defer("public", () =>
		sample.post(ctx, sampleLabel(ctx.guildT, name, n, sample.what)),
	);
}

async function list(ctx: GuildCtx) {
	const t = ctx.t.styles.command;
	const lines = await Promise.all(
		Object.entries(TOPICS).map(async ([name, topic]) =>
			t.listLine(
				await callOf(ctx, stylesCommand, { topic: name }),
				topic.summary(ctx.t),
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
				values: names(keysOf(TOPICS)),
			}),
		),
		sample: arg.optionalFirst(arg.number({ integer: true })),
		error: arg.optional(
			arg.oneOf({
				values: names(ERRORS),
			}),
		),
	},
	requires: samplesRequire,
	run(ctx, { topic, sample, error }) {
		if (!topic) return list(ctx);
		if (error) {
			if (topic !== "errors" || sample !== undefined)
				return fail(ctx.t.styles.command.onlyErrorsTakesKind);
			return errorSample(ctx, error);
		}
		const count = TOPICS[topic].samples(ctx.t).length;
		if (sample === undefined)
			// a topic of one sample (a panel) posts it
			return count === 1
				? postOne(ctx, topic, 1)
				: listSamples(ctx, topic);
		if (!Number.isInteger(sample) || sample < 1 || sample > count)
			return fail(ctx.t.styles.command.noSuchSample(topic, count));
		return postOne(ctx, topic, sample);
	},
});

export const styles: Feature = {
	name: "styles",
	commands: [stylesCommand],
	routes: [sampleRoute],
	elements: [interactionsPanel, errorsPanel],
};
export { en as stringsEn } from "./strings.en";
